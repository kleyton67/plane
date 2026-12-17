/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
// plane imports
import { Button } from "@makeplane/propel/components/button";
import {
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogHeading,
  DialogMain,
  DialogTitle,
} from "@makeplane/propel/components/dialog";
import { InputField } from "@makeplane/propel/components/input-field";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import { checkEmailValidity } from "@plane/utils";
// hooks
import { useInstance } from "@/hooks/store";

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

export const AddInstanceAdminModal = observer(function AddInstanceAdminModal(props: Props) {
  const { isOpen, onClose } = props;
  // i18n
  const { t } = useTranslation();
  // store hooks
  const { addInstanceAdmin } = useInstance();
  // states
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEmail("");
    setError(undefined);
    setIsSubmitting(false);
  }, [isOpen]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t("auth.common.email.errors.required"));
      return;
    }
    if (!checkEmailValidity(trimmedEmail)) {
      setError(t("auth.common.email.errors.invalid"));
      return;
    }
    setIsSubmitting(true);
    try {
      await addInstanceAdmin(trimmedEmail);
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("entity.add.success", { entity: t("common.admins") }),
      });
      onClose();
    } catch (err) {
      const errorResponse = err as { error?: string | string[] } | undefined;
      const message = Array.isArray(errorResponse?.error) ? errorResponse.error[0] : errorResponse?.error;
      setError(message ?? t("common.instance_admins_add_error"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="md">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>{t("common.instance_admins_add_title")}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody render={<div className="space-y-4" />}>
              <p className="text-body-xs-regular leading-5 text-tertiary">
                {t("common.instance_admins_add_description")}
              </p>
              <InputField
                id="instance-admin-email"
                name="email"
                type="email"
                size="lg"
                orientation="vertical"
                label={t("email")}
                placeholder={t("auth.common.email.placeholder")}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setError(undefined);
                }}
                error={error}
                autoComplete="email"
                required
              />
            </DialogBody>
          </DialogMain>
          <DialogActions>
            <Button
              variant="secondary"
              size="md"
              stretch="auto"
              onClick={onClose}
              label={t("common.cancel")}
              disabled={isSubmitting}
            />
            <Button
              variant="primary"
              size="md"
              stretch="auto"
              type="submit"
              loading={isSubmitting}
              label={isSubmitting ? t("common.adding") : t("common.instance_admins_add")}
            />
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
});
