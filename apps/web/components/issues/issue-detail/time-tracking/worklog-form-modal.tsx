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
import { TextAreaField } from "@makeplane/propel/components/text-area-field";
import { useTranslation } from "@plane/i18n";
import { formatDuration } from "@plane/utils";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: { duration: number; description: string }) => Promise<void>;
  initialDuration?: number;
  initialDescription?: string;
  isEditing?: boolean;
};

export const WorkLogFormModal = observer(function WorkLogFormModal(props: Props) {
  const { isOpen, onClose, onSubmit, initialDuration = 0, initialDescription = "", isEditing = false } = props;
  // states
  const [duration, setDuration] = useState(String(initialDuration || ""));
  const [description, setDescription] = useState(initialDescription);
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // i18n
  const { t } = useTranslation();

  useEffect(() => {
    if (!isOpen) return;
    setDuration(initialDuration ? String(initialDuration) : "");
    setDescription(initialDescription);
    setError(undefined);
    setIsSubmitting(false);
  }, [initialDuration, initialDescription, isOpen]);

  const minutes = Number(duration);
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!Number.isFinite(minutes) || minutes < 1) {
      setError(t("common.errors.required"));
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit({ duration: Math.round(minutes), description: description.trim() });
      onClose();
    } catch {
      setError(t("common.errors.default.message"));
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
                <DialogTitle>{t("time_tracking")}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody render={<div className="space-y-4" />}>
              <InputField
                size="lg"
                orientation="vertical"
                id="worklog-duration"
                type="number"
                min={1}
                max={1440}
                label={t("common.duration")}
                hint={minutes > 0 ? formatDuration(minutes * 60) : undefined}
                value={duration}
                onChange={(event) => {
                  setDuration(event.target.value);
                  setError(undefined);
                }}
                error={error}
              />
              <TextAreaField
                size="lg"
                resize="none"
                autoResize
                maxRows={6}
                id="worklog-description"
                name="description"
                label={t("common.description")}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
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
              label={isEditing ? t("common.save") : t("common.add")}
            />
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
});
