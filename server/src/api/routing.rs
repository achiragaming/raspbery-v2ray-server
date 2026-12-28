use super::{Res, done};
use crate::{
    app::App,
    links,
    state::{self, Group, Rule, RuleSet, SECRETS, State, VPN, node_name},
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::collections::BTreeSet;

pub fn routing(app: &App) -> Res {
    let st = app.state();
    let nodes: Vec<Value> = st
        .nodes
        .iter()
        .map(|n| {
            let mut n = n.clone();
            for k in SECRETS {
                if n.get(k).is_some() {
                    n[k] = json!("");
                }
            }
            n
        })
        .collect();
    Ok(json!({
        "nodes": nodes, "groups": st.groups, "default": st.default_target, "dns": st.dns_target, "rules": st.rules, "rule_sets": st.rule_sets,
        "targets": st.targets(), "kinds": state::RULE_KINDS
    }))
}

#[derive(Deserialize)]
pub struct Target {
    target: String,
}

pub async fn set_default(app: &App, b: Target) -> Res {
    done(
        app.update(|s| {
            s.default_target = b.target;
            Ok(())
        })
        .await?,
    )
}

pub async fn set_dns(app: &App, b: Target) -> Res {
    done(
        app.update(|s| {
            s.dns_target = b.target;
            Ok(())
        })
        .await?,
    )
}

#[derive(Deserialize)]
pub struct NewNodes {
    text: String,
}

/// Also makes the VPN group use it.
pub fn push_node(s: &mut State, n: Value) {
    let name = node_name(&n).to_string();
    s.nodes.push(n);
    if let Some(vpn) = s.groups.iter_mut().find(|g| g.name == VPN && g.kind != "select") {
        // Without a node it had nothing but the direct way out.
        if s.nodes.len() == 1 {
            vpn.members.clear();
        }
        vpn.members.push(name);
    }
}

/// Leaves out what is there already, and finds another name for what only sounds the same.
pub fn push_nodes(s: &mut State, nodes: Vec<Value>) -> usize {
    let mut taken: BTreeSet<String> =
        s.nodes.iter().map(node_name).chain(s.groups.iter().map(|g| g.name.as_str())).map(String::from).collect();
    let mut added = 0;
    for mut n in nodes {
        if s.nodes.contains(&n) {
            continue;
        }
        let name = node_name(&n).to_string();
        if let Some(free) = taken.contains(&name).then(|| (2..).map(|i| format!("{name} {i}")).find(|x| !taken.contains(x))).flatten() {
            n["name"] = json!(free);
        }
        taken.insert(node_name(&n).into());
        push_node(s, n);
        added += 1;
    }
    added
}

pub async fn add_nodes(app: &App, new: NewNodes) -> Res {
    let nodes = links::read(&new.text)?;
    done(
        app.update(|s| match push_nodes(s, nodes) {
            0 => Err("You already have these nodes".into()),
            _ => Ok(()),
        })
        .await?,
    )
}

/// With their secrets, to paste them somewhere else.
pub fn copy_nodes(app: &App, name: Option<&str>) -> Res {
    let state = app.state();
    let nodes: Vec<Value> = state.nodes.iter().filter(|n| name.is_none_or(|name| node_name(n) == name)).cloned().collect();
    if nodes.is_empty() {
        return Err("That node no longer exists".into());
    }
    Ok(json!({"text": links::write(&nodes)?}))
}

pub async fn edit_node(app: &App, name: &str, mut n: Map<String, Value>) -> Res {
    done(
        app.update(|s| {
            let i = s.nodes.iter().position(|x| node_name(x) == name).ok_or("That node no longer exists")?;
            for k in SECRETS {
                if n.get(k).is_some_and(|v| v == "") {
                    n.insert(k.into(), s.nodes[i][k].clone());
                }
            }
            let n = Value::Object(n);
            s.rename(name, node_name(&n));
            s.nodes[i] = n;
            Ok(())
        })
        .await?,
    )
}

pub async fn delete_node(app: &App, name: &str) -> Res {
    done(
        app.update(|s| {
            s.nodes.retain(|n| node_name(n) != name);
            s.groups.iter_mut().for_each(|g| g.members.retain(|m| m != name));
            if let Some(vpn) = s.groups.iter_mut().find(|g| g.name == VPN && g.members.is_empty()).filter(|_| s.nodes.is_empty()) {
                vpn.members.push("DIRECT".into());
            }
            Ok(())
        })
        .await?,
    )
}

/// Add a group, or replace the one called `name`.
pub async fn set_group(app: &App, name: Option<&str>, group: Group) -> Res {
    done(
        app.update(|s| {
            let Some(name) = name else {
                s.groups.push(group);
                return Ok(());
            };
            if name == VPN && group.name != VPN {
                return Err("The VPN group can't be renamed".into());
            }
            let i = s.groups.iter().position(|g| g.name == name).ok_or("That group no longer exists")?;
            s.rename(name, &group.name.clone());
            s.groups[i] = group;
            Ok(())
        })
        .await?,
    )
}

pub async fn delete_group(app: &App, name: &str) -> Res {
    done(
        app.update(|s| {
            s.groups.retain(|g| g.name != name);
            s.groups.iter_mut().for_each(|g| g.members.retain(|m| m != name));
            Ok(())
        })
        .await?,
    )
}

pub async fn set_rule_sets(app: &App, sets: Vec<RuleSet>) -> Res {
    done(
        app.update(|s| {
            s.rule_sets = sets;
            Ok(())
        })
        .await?,
    )
}

pub async fn set_rules(app: &App, rules: Vec<Rule>) -> Res {
    done(
        app.update(|s| {
            s.rules = rules;
            Ok(())
        })
        .await?,
    )
}
