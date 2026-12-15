import { Problem } from "@/components/custom-ui/feedback";
import { LocationAutocomplete } from "@/components/custom-ui/location-autocomplete";
import { SelectCombobox } from "@/components/custom-ui/select-combobox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { rpc } from "@/lib/supabase";
import {
  partnerSchema,
  partnerStatuses,
  partnerStatusLabels,
  partnerTypes,
  partnerTypeLabels,
  type SupplierPartner,
} from "./model";
import { usePartnerMutation } from "./queries";

export function PartnerFormDialog({
  partner,
  onClose,
}: {
  partner: SupplierPartner | null;
  onClose: () => void;
}) {
  const save = usePartnerMutation(async (data: FormData) => {
    const result = partnerSchema.safeParse({
      ...Object.fromEntries(data),
      commissionRate: Number(data.get("commissionRate")),
    });
    if (!result.success) throw new Error(result.error.issues[0].message);
    return rpc("save_supplier_partner", {
      input: result.data,
      partner_id: partner?.id,
    });
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent
        className="sm:max-w-xl sm:p-6"
        showCloseButton={!save.isPending}
      >
        <DialogHeader>
          <DialogTitle>{partner ? "Edit partner" : "Add partner"}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(new FormData(event.currentTarget), {
              onSuccess: onClose,
            });
          }}
        >
          <fieldset
            disabled={save.isPending}
            className="grid min-w-0 gap-4 sm:grid-cols-2"
          >
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="partner-name">Partner name</FieldLabel>
              <Input
                id="partner-name"
                name="name"
                defaultValue={partner?.name}
                required
                minLength={2}
                maxLength={160}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="partner-type">Partner type</FieldLabel>
              <SelectCombobox
                id="partner-type"
                name="partnerType"
                defaultValue={partner?.partnerType ?? "transport"}
                options={partnerTypes.map((value) => ({
                  value,
                  label: partnerTypeLabels[value],
                }))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="partner-location">Location</FieldLabel>
              <LocationAutocomplete
                id="partner-location"
                name="location"
                defaultValue={partner?.location}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="contact-name">Contact name</FieldLabel>
              <Input
                id="contact-name"
                name="contactName"
                defaultValue={partner?.contactName}
                maxLength={120}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="contact-phone">Contact phone</FieldLabel>
              <Input
                id="contact-phone"
                name="contactPhone"
                type="tel"
                defaultValue={partner?.contactPhone}
                maxLength={40}
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="contact-email">Contact email</FieldLabel>
              <Input
                id="contact-email"
                name="contactEmail"
                type="email"
                defaultValue={partner?.contactEmail}
                maxLength={160}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="partner-commission">
                Commission rate (%)
              </FieldLabel>
              <Input
                id="partner-commission"
                name="commissionRate"
                type="number"
                min={0}
                max={100}
                step="0.01"
                required
                defaultValue={partner?.commissionRate ?? 0}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="partner-status">Status</FieldLabel>
              <SelectCombobox
                id="partner-status"
                name="status"
                defaultValue={partner?.status ?? "active"}
                options={partnerStatuses.map((value) => ({
                  value,
                  label: partnerStatusLabels[value],
                }))}
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor="partner-notes">Notes</FieldLabel>
              <Textarea
                id="partner-notes"
                name="notes"
                defaultValue={partner?.notes}
                maxLength={1500}
              />
            </Field>
          </fieldset>
          {save.error && <Problem error={save.error} />}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={save.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending
                ? "Saving…"
                : partner
                  ? "Save changes"
                  : "Add partner"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
