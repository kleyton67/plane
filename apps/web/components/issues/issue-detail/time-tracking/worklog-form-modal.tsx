/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useRef, useState } from "react";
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
import type { TIssueWorkLogPayload } from "@plane/types";
import { formatDuration } from "@plane/utils";
// local imports
import { fromDateTimeLocalInput, getWorklogMinutes, toDateTimeLocalInput } from "./helpers";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: TIssueWorkLogPayload & { description: string }) => Promise<void>;
  initialStartedAt?: string;
  initialEndedAt?: string;
  initialDescription?: string;
  isEditing?: boolean;
};

export const WorkLogFormModal = observer(function WorkLogFormModal(props: Props) {
  const {
    isOpen,
    onClose,
    onSubmit,
    initialStartedAt,
    initialEndedAt,
    initialDescription = "",
    isEditing = false,
  } = props;
  // refs
  const formRef = useRef<HTMLFormElement>(null);
  // states
  const [startedAt, setStartedAt] = useState("");
  const [endedAt, setEndedAt] = useState("");
  const [description, setDescription] = useState(initialDescription);
  const [startError, setStartError] = useState<string | undefined>(undefined);
  const [endError, setEndError] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // i18n
  const { t } = useTranslation();

  useEffect(() => {
    if (!isOpen) return;
    setStartedAt(initialStartedAt ? toDateTimeLocalInput(initialStartedAt) : "");
    setEndedAt(initialEndedAt ? toDateTimeLocalInput(initialEndedAt) : "");
    setDescription(initialDescription);
    setStartError(undefined);
    setEndError(undefined);
    setIsSubmitting(false);
  }, [initialStartedAt, initialEndedAt, initialDescription, isOpen]);

  const startedAtIso = fromDateTimeLocalInput(startedAt);
  const endedAtIso = fromDateTimeLocalInput(endedAt);
  const minutes = startedAtIso && endedAtIso ? getWorklogMinutes(startedAtIso, endedAtIso) : 0;

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setStartError(undefined);
    setEndError(undefined);
    if (!startedAtIso) {
      setStartError(t("common.errors.required"));
      return;
    }
    if (!endedAtIso) {
      setEndError(t("common.errors.required"));
      return;
    }
    if (minutes <= 0 || minutes > 1440) {
      setEndError(t("common.errors.invalid_time_range"));
      return;
    }
    setIsSubmitting(true);
    try {
      await onSubmit({
        started_at: startedAtIso,
        ended_at: endedAtIso,
        description: description.trim(),
      });
      onClose();
    } catch {
      setEndError(t("common.errors.default.message"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // Clicking outside saves the worklog; only the Cancel button discards it.
        if (eventDetails.reason === "outside-press") {
          formRef.current?.requestSubmit();
          return;
        }
        // Escape and other dismissals are ignored so Cancel is the only way out.
      }}
    >
      <DialogContent size="md">
        <form ref={formRef} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogMain>
            <DialogHeader>
              <DialogHeading>
                <DialogTitle>{t("time_tracking")}</DialogTitle>
              </DialogHeading>
            </DialogHeader>
            <DialogBody render={<div className="space-y-4" />}>
              <div className="grid grid-cols-2 gap-3">
                <InputField
                  size="lg"
                  orientation="vertical"
                  id="worklog-started-at"
                  type="datetime-local"
                  label={t("common.start_time")}
                  value={startedAt}
                  onChange={(event) => {
                    setStartedAt(event.target.value);
                    setStartError(undefined);
                    setEndError(undefined);
                  }}
                  error={startError}
                />
                <InputField
                  size="lg"
                  orientation="vertical"
                  id="worklog-ended-at"
                  type="datetime-local"
                  label={t("common.end_time")}
                  hint={minutes > 0 ? formatDuration(minutes * 60) : undefined}
                  value={endedAt}
                  onChange={(event) => {
                    setEndedAt(event.target.value);
                    setEndError(undefined);
                  }}
                  error={endError}
                />
              </div>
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
