import { useState } from "react";
import { NoResults, Problem } from "@/components/custom-ui/feedback";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useMoney } from "@/features/currency/currency-provider";
import { rpc } from "@/lib/supabase";
import { packagePartnerLinkSchema, type PartnerWorkspace } from "./model";
import { usePartnerMutation } from "./queries";

export function PackageAssignments({
  workspace,
}: {
  workspace: PartnerWorkspace;
}) {
  const { partners, packages, links } = workspace;
  const money = useMoney();
  const [partnerId, setPartnerId] = useState("");
  const [packageId, setPackageId] = useState("");
  const active = partners.filter((p) => p.status === "active");
  const selected = active.find((p) => p.id === partnerId);
  const existing = links.find(
    (l) => l.partnerId === partnerId && l.packageId === packageId,
  );
  const save = usePartnerMutation(async (data: FormData) => {
    const result = packagePartnerLinkSchema.safeParse({
      partnerId,
      packageId,
      roleLabel: data.get("roleLabel"),
      costLkr: Number(data.get("costLkr")),
    });
    if (!result.success) throw new Error(result.error.issues[0].message);
    return rpc("link_package_partner", {
      partner_id: result.data.partnerId,
      package_id: result.data.packageId,
      role_label: result.data.roleLabel,
      cost_lkr: result.data.costLkr,
    });
  });
  const unlink = usePartnerMutation((id: string) =>
    rpc("unlink_package_partner", { link_id: id }),
  );
  const busy = save.isPending || unlink.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Package assignments</CardTitle>
        <CardDescription>
          Choose a partner and package to add or update their role and cost.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!active.length || !packages.length ? (
          <NoResults
            title={!active.length ? "No active partners" : "No packages yet"}
            description={
              !active.length
                ? "Add or activate a partner to assign them to an experience."
                : "Create a package first. You can assign partners to drafts."
            }
          />
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              save.mutate(new FormData(form), {
                onSuccess: () => {
                  form.reset();
                  setPartnerId("");
                  setPackageId("");
                },
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="assignment-partner">
                Active partner
              </FieldLabel>
              <SelectCombobox
                id="assignment-partner"
                placeholder="Choose a partner"
                value={selected?.id ?? ""}
                onValueChange={setPartnerId}
                disabled={busy}
                options={active.map((p) => ({
                  value: p.id,
                  label: [p.name, p.location].filter(Boolean).join(" · "),
                }))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="assignment-package">Package</FieldLabel>
              <SelectCombobox
                id="assignment-package"
                placeholder="Choose a package"
                value={packageId}
                onValueChange={setPackageId}
                disabled={busy}
                options={packages.map((p) => ({
                  value: p.id,
                  label: [p.title, p.destination, !p.published && "Draft"]
                    .filter(Boolean)
                    .join(" · "),
                }))}
              />
            </Field>
            <div
              key={existing?.id ?? "new"}
              className="grid gap-3 sm:grid-cols-2"
            >
              <Field>
                <FieldLabel htmlFor="assignment-role">Role</FieldLabel>
                <Input
                  id="assignment-role"
                  name="roleLabel"
                  placeholder="Airport transfer"
                  maxLength={120}
                  defaultValue={existing?.roleLabel}
                  disabled={busy}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="assignment-cost">Cost (LKR)</FieldLabel>
                <Input
                  id="assignment-cost"
                  name="costLkr"
                  type="number"
                  min={0}
                  max={9999999999.99}
                  step="0.01"
                  defaultValue={existing?.costLkr ?? 0}
                  required
                  disabled={busy}
                />
              </Field>
            </div>
            {save.error && <Problem error={save.error} />}
            <Button
              type="submit"
              disabled={
                busy || !selected || !packages.some((p) => p.id === packageId)
              }
            >
              {save.isPending
                ? "Saving…"
                : existing
                  ? "Update assignment"
                  : "Link partner"}
            </Button>
          </form>
        )}
        {unlink.error && <Problem error={unlink.error} />}
        {links.length > 0 && (
          <ul className="divide-y border-t">
            {links.map((link) => (
              <li
                key={link.id}
                className="flex flex-wrap items-center justify-between gap-2 py-3 last:pb-0 [overflow-wrap:anywhere]"
              >
                <div>
                  <strong>{link.packageTitle}</strong>
                  <p className="text-muted-foreground">
                    {[link.partnerName, link.roleLabel]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-medium tabular-nums">
                    {money(link.costLkr)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={
                      "Unlink " +
                      link.partnerName +
                      " from " +
                      link.packageTitle
                    }
                    onClick={() => unlink.mutate(link.id)}
                  >
                    Unlink
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
