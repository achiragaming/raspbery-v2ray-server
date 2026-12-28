import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { GroupPicker, pickedGroups } from "@/components/group-picker"
import { OptionSelect } from "@/components/option-select"
import { BlockIcon, CheckIcon, PlusIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel, Round } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DomainRule } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const TYPES = [
  { value: "deny", label: "Block" },
  { value: "allow", label: "Allow" },
]
const KINDS = [
  { value: "exact", label: "Exact" },
  { value: "regex", label: "Regex" },
]
const url = (d: DomainRule) =>
  `/pihole/domains/${d.type}/${d.kind}/${encodeURIComponent(d.domain)}`
const body = ({ type, kind, comment, groups, enabled }: DomainRule) => ({
  type,
  kind,
  comment,
  groups,
  enabled,
})

function DomainDialog({
  rule,
  onClose,
}: {
  rule: DomainRule | null
  onClose: () => void
}) {
  const [type, setType] = useState<string>(rule?.type ?? "deny")
  const [kind, setKind] = useState<string>(rule?.kind ?? "exact")
  return (
    <FormDialog
      title={rule ? "Edit domain" : "Add domain"}
      action={rule ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const values = {
          type,
          kind,
          comment: text(data, "comment") || null,
          groups: pickedGroups(data),
          enabled: rule?.enabled ?? true,
        }
        return rule
          ? {
              path: url(rule),
              method: "PUT",
              body: values,
              done: "Domain saved",
            }
          : {
              path: `/pihole/domains/${type}/${kind}`,
              body: { domain: text(data, "domain"), ...values },
              done: "Domain added",
            }
      }}
    >
      {rule ? (
        <p className="font-mono text-sm break-all">{rule.domain}</p>
      ) : (
        <TextField
          label="Domain"
          name="domain"
          required
          autoFocus
          placeholder={
            kind === "exact" ? "ads.example.com" : "(^|\\.)example\\.com$"
          }
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <Labelled label="Action">
          <OptionSelect
            label="Action"
            className="w-full"
            value={type}
            onChange={setType}
            options={TYPES}
          />
        </Labelled>
        <Labelled label="Match">
          <OptionSelect
            label="Match"
            className="w-full"
            value={kind}
            onChange={setKind}
            options={KINDS}
          />
        </Labelled>
      </div>
      <TextField
        label="Comment"
        name="comment"
        defaultValue={rule?.comment ?? ""}
      />
      <Labelled label="Groups">
        <GroupPicker selected={rule?.groups ?? [0]} />
      </Labelled>
    </FormDialog>
  )
}

function DnsDomains() {
  const query = useQuery(queries.pihole<{ domains: DomainRule[] }>("domains"))
  const [search, setSearch] = useState("")
  const [show, setShow] = useState<"all" | DomainRule["type"]>("all")
  const [editing, setEditing] = useState<DomainRule | "new" | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const remove = async (d: DomainRule) => {
    if (
      await confirm({
        title: "Delete this domain?",
        body: d.domain,
        action: "Delete",
      })
    )
      mutate({ path: url(d), method: "DELETE", done: "Domain deleted" })
  }
  return (
    <Page
      title="Domains"
      actions={
        <>
          <Segments
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              ["all", "All"],
              ["deny", "Blocked"],
              ["allow", "Allowed"],
            ]}
          />
          <Input
            type="search"
            className="w-56"
            placeholder="Find"
            aria-label="Find a domain"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button onClick={() => setEditing("new")}>
            <PlusIcon />
            Add domain
          </Button>
        </>
      }
    >
      <Panel flush>
        <Load query={query}>
          {(d) => {
            const rows = d.domains.filter(
              (x) =>
                (show === "all" || x.type === show) &&
                `${x.domain} ${x.comment ?? ""}`
                  .toLowerCase()
                  .includes(search.trim().toLowerCase())
            )
            return rows.length ? (
              <ul className="divide-y">
                {rows.map((x) => (
                  <Item
                    key={x.id}
                    lead={
                      <Round
                        icon={x.type === "deny" ? BlockIcon : CheckIcon}
                        className={cn(!x.enabled && "opacity-50")}
                      />
                    }
                    title={x.comment || x.domain}
                    text={
                      x.comment
                        ? x.domain
                        : x.kind === "regex"
                          ? "Pattern"
                          : "This address only"
                    }
                    onOpen={() => setEditing(x)}
                  >
                    <Badge
                      variant={x.type === "deny" ? "destructive" : "default"}
                      className="max-sm:hidden"
                    >
                      {x.type === "deny" ? "Blocked" : "Allowed"}
                    </Badge>
                    <Switch
                      aria-label={`Use ${x.domain}`}
                      checked={x.enabled}
                      onCheckedChange={(enabled) =>
                        mutate({
                          path: url(x),
                          method: "PUT",
                          body: body({ ...x, enabled }),
                        })
                      }
                    />
                    <RowMenu
                      label={x.domain}
                      items={[
                        { label: "Edit", run: () => setEditing(x) },
                        {
                          label: "Delete",
                          danger: true,
                          run: () => void remove(x),
                        },
                      ]}
                    />
                  </Item>
                ))}
              </ul>
            ) : (
              <Blank>
                {search || show !== "all" ? "No matches" : "No domains"}
              </Blank>
            )
          }}
        </Load>
      </Panel>
      {editing && (
        <DomainDialog
          rule={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/pihole/domains")({
  loader: load([queries.pihole("domains"), queries.pihole("groups")]),
  component: DnsDomains,
})
