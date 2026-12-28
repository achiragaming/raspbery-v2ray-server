//! Named configs: one is active, the others wait until they are switched to.
use super::{Res, done};
use crate::{
    app::App,
    builder,
    state::{DEFAULT, SECRETS, Saved, State, node_name},
};
use serde::Deserialize;
use serde_json::{Value, json};

pub fn configs(app: &App) -> Res {
    let state = app.state();
    let row = |name: &str, active: bool, s: &Saved| {
        let named = |ip: &str| state.devices.get(ip).map(|d| d.name.as_str()).filter(|n| !n.is_empty()).unwrap_or(ip).to_string();
        let devices = s.devices.iter().filter(|(_, target)| *target != DEFAULT);
        json!({
            "name": name, "active": active, "nodes": s.nodes.iter().map(node_name).collect::<Vec<_>>(), "groups": s.groups,
            "rules": s.rules, "default": s.default_target,
            "devices": devices.map(|(ip, target)| json!({"name": named(ip), "target": target})).collect::<Vec<_>>()
        })
    };
    let mut rows = vec![row(&state.config, true, &state.current())];
    rows.extend(state.saved.iter().map(|(name, saved)| row(name, false, saved)));
    Ok(json!(rows))
}

#[derive(Deserialize)]
pub struct NewConfig {
    name: String,
    /// Copy this config. With neither this nor `yaml`, only the nodes of the active one are kept.
    from: Option<String>,
    yaml: Option<String>,
}

pub async fn create(app: &App, new: NewConfig) -> Res {
    let mut skipped = vec![];
    app.update(|s| {
        let made = match (&new.from, &new.yaml) {
            (_, Some(yaml)) => {
                let profile: Value = serde_yaml_ng::from_str(yaml).map_err(|e| format!("That isn't valid YAML: {e}"))?;
                let (saved, left_out) = Saved::from_clash(&profile, "");
                if saved.nodes.is_empty() {
                    return Err("There are no nodes in that file".into());
                }
                skipped = left_out;
                saved
            }
            (Some(from), _) if *from == s.config => s.current(),
            (Some(from), _) => s.saved.get(from).cloned().ok_or("That config no longer exists")?,
            _ => Saved::from_clash(&json!({"proxies": s.nodes}), s.vpn_members().first().map_or("", |m| m)).0,
        };
        if s.config == new.name || s.saved.contains_key(&new.name) {
            return Err(format!("There is already a config called \"{}\"", new.name));
        }
        s.saved.insert(new.name.clone(), made);
        // It must be usable before it is kept, or switching to it would only fail later.
        let mut trial = State::clone(s);
        trial.switch(&new.name)?;
        trial.validate(&app.cfg)
    })
    .await?;
    done((!skipped.is_empty()).then(|| format!("Left out: {}", skipped.join("; "))))
}

pub async fn switch(app: &App, name: &str) -> Res {
    done(app.update(|s| s.switch(name)).await?)
}

#[derive(Deserialize)]
pub struct Name {
    name: String,
}

pub async fn rename(app: &App, old: &str, new: Name) -> Res {
    done(
        app.update(|s| {
            if s.saved.contains_key(&new.name) {
                return Err(format!("There is already a config called \"{}\"", new.name));
            }
            if s.config == old {
                s.config = new.name;
            } else {
                let saved = s.saved.remove(old).ok_or("That config no longer exists")?;
                s.saved.insert(new.name, saved);
            }
            Ok(())
        })
        .await?,
    )
}

pub async fn delete(app: &App, name: &str) -> Res {
    done(
        app.update(|s| {
            if s.config == name {
                return Err("Switch to another config first".into());
            }
            s.saved.remove(name).map(|_| ()).ok_or_else(|| "That config no longer exists".into())
        })
        .await?,
    )
}

fn mask(v: &mut Value) {
    match v {
        Value::Object(map) => map.iter_mut().for_each(|(key, v)| match v {
            Value::String(s) if SECRETS.contains(&key.as_str()) => *s = "********".into(),
            v => mask(v),
        }),
        Value::Array(list) => list.iter_mut().for_each(mask),
        _ => {}
    }
}

/// What Clash runs, with the secrets hidden.
pub fn yaml(app: &App) -> Res {
    let profile = builder::load_profiles(&app.cfg.profiles_dir)?;
    let mut config = builder::build(&profile, &app.state(), &app.hosts(), &app.cfg, &app.lines.ready());
    mask(&mut config);
    Ok(json!({"yaml": serde_yaml_ng::to_string(&config).map_err(|e| e.to_string())?}))
}

/// The part under every config.
pub fn system(app: &App) -> Res {
    let (state, cfg) = (app.state(), &app.cfg);
    let used = if state.protect.vpn_only { builder::without_direct(&state) } else { State::clone(&state) };
    let rules = builder::system_rules(&used, &app.hosts(), cfg);
    Ok(json!({
        "router": cfg.lan_gateway, "subnet": cfg.lan_subnet, "pihole_ip": cfg.pihole_ip, "clash_ip": cfg.clash_ip,
        "dhcp": state.pihole.dhcp_active, "dns": state.clash.dns, "config": state.config, "default": state.default_target,
        "rules": rules.iter().map(|(what, rule)| {
            let mut parts = rule.split(',').skip(1);
            json!({"what": what, "value": parts.next(), "target": parts.next()})
        }).collect::<Vec<_>>()
    }))
}
