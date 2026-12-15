import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Loading, NoResults, Problem } from "@/components/custom-ui/feedback";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useMoney } from "@/features/currency/currency-provider";
import { accountQuery } from "@/lib/queries";
import { rpc } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  filterPartners,
  partnerSchema,
  partnerStatuses,
  partnerStatusLabels,
  partnerTypes,
  partnerTypeLabels,
  summarizePartners,
  type SupplierPartner,
} from "./model";
import { PackageAssignments } from "./package-assignments";
import { PartnerFormDialog } from "./partner-form-dialog";
import { supplierPartnersQuery, usePartnerMutation } from "./queries";

export function PartnersPage() {
  const account = useQuery(accountQuery());
  if (account.isPending) return <Loading />;
  if (account.error) return <Problem error={account.error} />;
  if (
    account.data.onboarding !== "completed" ||
    !account.data.roles.some((role) =>
      ["provider", "guide", "admin"].includes(role),
    )
  ) {
    return (
      <NoResults
        title="Partner management is for Local Buddies and admins"
        description="Sign in with a completed Local Buddy, guide or admin account to manage suppliers."
      />
    );
  }
  return <Workspace />;
}

function Workspace() {
  const query = useQuery(supplierPartnersQuery());
  const money = useMoney();
  const [editing, setEditing] = useState<SupplierPartner | "new" | null>(null);
  if (query.isPending) return <Loading />;
  if (query.error) return <Problem error={query.error} />;
  const summary = summarizePartners(query.data);
  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1>Suppliers &amp; partners</h1>
          <p className="mt-2 text-muted-foreground">
            Keep track of contacts, commissions and costs for each experience.
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>
          <Plus aria-hidden="true" />
          Add partner
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Active partners", summary.activeCount],
          ["Linked packages", summary.linkedPackagesCount],
          [
            "Average commission",
            summary.averageCommission.toLocaleString("en-US", {
              maximumFractionDigits: 2,
            }) + "%",
          ],
          ["Linked costs", money(summary.totalCostLkr)],
        ].map(([label, value]) => (
          <Card key={label} size="sm">
            <CardHeader>
              <CardDescription>{label}</CardDescription>
              <CardTitle className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-2xl">
                {value}
              </CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Directory partners={query.data.partners} onEdit={setEditing} />
        <PackageAssignments workspace={query.data} />
      </div>
      {editing && (
        <PartnerFormDialog
          partner={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function Directory({
  partners,
  onEdit,
}: {
  partners: SupplierPartner[];
  onEdit: (partner: SupplierPartner) => void;
}) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const rows = filterPartners(partners, query, type, status);
  const toggle = usePartnerMutation(async (partner: SupplierPartner) =>
    rpc("save_supplier_partner", {
      partner_id: partner.id,
      input: partnerSchema.parse({
        ...partner,
        status: partner.status === "active" ? "paused" : "active",
      }),
    }),
  );
  const remove = usePartnerMutation((id: string) =>
    rpc("delete_supplier_partner", { partner_id: id }),
  );
  const busy = toggle.isPending || remove.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Partner directory</CardTitle>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Input
            type="search"
            aria-label="Search partners"
            placeholder="Search partners"
            className="col-span-2 sm:col-span-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <SelectCombobox
            id="filter-partner-type"
            ariaLabel="Filter by type"
            value={type}
            onValueChange={setType}
            options={[
              { value: "all", label: "All types" },
              ...partnerTypes.map((value) => ({
                value,
                label: partnerTypeLabels[value],
              })),
            ]}
          />
          <SelectCombobox
            id="filter-partner-status"
            ariaLabel="Filter by status"
            value={status}
            onValueChange={setStatus}
            options={[
              { value: "all", label: "All statuses" },
              ...partnerStatuses.map((value) => ({
                value,
                label: partnerStatusLabels[value],
              })),
            ]}
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {toggle.error && <Problem error={toggle.error} />}
        {remove.error && <Problem error={remove.error} />}
        {!partners.length ? (
          <NoResults
            title="No partners yet"
            description="Add your first supplier to record their rates and assign them to packages."
          />
        ) : !rows.length ? (
          <NoResults
            title="No matching partners"
            description="Try a different search, type or status."
          />
        ) : (
          <ul className="divide-y">
            {rows.map((p) => (
              <li
                key={p.id}
                className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 [overflow-wrap:anywhere]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{p.name}</h2>
                    <p className="text-muted-foreground">
                      {[partnerTypeLabels[p.partnerType], p.location]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={cn(
                      p.status === "active"
                        ? "bg-secondary text-primary"
                        : "text-muted-foreground",
                    )}
                  >
                    {partnerStatusLabels[p.status]}
                  </Badge>
                </div>
                {(p.contactName || p.contactEmail || p.contactPhone) && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {p.contactName && <span>{p.contactName}</span>}
                    {p.contactPhone && (
                      <a
                        className="text-primary hover:underline"
                        href={"tel:" + p.contactPhone}
                      >
                        {p.contactPhone}
                      </a>
                    )}
                    {p.contactEmail && (
                      <a
                        className="text-primary hover:underline"
                        href={"mailto:" + p.contactEmail}
                      >
                        {p.contactEmail}
                      </a>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium tabular-nums">
                    {p.commissionRate}% commission
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onEdit(p)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => toggle.mutate(p)}
                    >
                      {p.status === "active" ? "Pause" : "Activate"}
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={busy}
                      aria-label={"Delete " + p.name}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Delete “" +
                              p.name +
                              "” and all its package assignments? This cannot be undone.",
                          )
                        )
                          remove.mutate(p.id);
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
