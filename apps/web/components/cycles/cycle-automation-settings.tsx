/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
import useSWR from "swr";
// plane imports
import { Button } from "@makeplane/propel/components/button";
import { InputField } from "@makeplane/propel/components/input-field";
import { Switch } from "@makeplane/propel/components/switch";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TCycleAutomationInput } from "@plane/types";
import { renderFormattedDate } from "@plane/utils";
// components
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
// services
import { CycleService } from "@/services/cycle.service";

const cycleService = new CycleService();

type Props = {
  workspaceSlug: string;
  projectId: string;
};

export const CycleAutomationSettings = observer(function CycleAutomationSettings(props: Props) {
  const { workspaceSlug, projectId } = props;
  // i18n
  const { t } = useTranslation();
  // states
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState("Cycle");
  const [intervalDays, setIntervalDays] = useState(7);
  const [error, setError] = useState<string | undefined>(undefined);
  const [isSaving, setIsSaving] = useState(false);
  // derived values
  const swrKey = `CYCLE_AUTOMATION_${workspaceSlug}_${projectId}`;
  const {
    data: automation,
    isLoading,
    mutate,
  } = useSWR(swrKey, () => cycleService.fetchCycleAutomation(workspaceSlug, projectId));

  useEffect(() => {
    if (!isEditing) return;
    setName(automation?.name ?? "Cycle");
    setIntervalDays(automation?.interval_days ?? 7);
    setError(undefined);
  }, [automation, isEditing]);

  const save = async (data: TCycleAutomationInput, isUpdate: boolean) => {
    setIsSaving(true);
    try {
      await cycleService.saveCycleAutomation(workspaceSlug, projectId, data);
      await mutate();
      setToast({
        type: "success",
        title: t("common.success"),
        message: t(
          isUpdate
            ? "project_settings.cycles.auto_schedule.toast.save.success.message_update"
            : "project_settings.cycles.auto_schedule.toast.save.success.message_create"
        ),
      });
      setIsEditing(false);
      return true;
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t(
          isUpdate
            ? "project_settings.cycles.auto_schedule.toast.save.error.message_update"
            : "project_settings.cycles.auto_schedule.toast.save.error.message_create"
        ),
      });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError(t("project_settings.cycles.auto_schedule.form.cycle_title.validation.required"));
      return;
    }
    if (!Number.isFinite(intervalDays) || intervalDays < 1) {
      setError(t("project_settings.cycles.auto_schedule.form.cycle_duration.validation.positive"));
      return;
    }
    setError(undefined);
    await save({ name: name.trim(), interval_days: Math.min(365, Math.round(intervalDays)) }, !!automation);
  };

  const handleToggle = async (enabled: boolean) => {
    if (!automation) return;
    setIsSaving(true);
    try {
      await cycleService.updateCycleAutomation(workspaceSlug, projectId, automation.id, { is_enabled: enabled });
      await mutate();
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("project_settings.cycles.auto_schedule.toast.toggle.success.message"),
      });
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("project_settings.cycles.auto_schedule.toast.toggle.error.message"),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!automation) return;
    setIsSaving(true);
    try {
      await cycleService.deleteCycleAutomation(workspaceSlug, projectId, automation.id);
      await mutate();
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("entity.delete.success", {
          entity: t("project_settings.cycles.auto_schedule.heading"),
        }),
      });
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("common.errors.default.message"),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const intervalUnit = t("project_settings.cycles.auto_schedule.form.cooldown_period.unit");
  const nextRunLabel = automation?.next_run_at
    ? `${t("common.next")}: ${renderFormattedDate(automation.next_run_at) ?? ""}`
    : undefined;
  const summary = automation
    ? `${automation.name} · ${automation.interval_days} ${intervalUnit}${nextRunLabel ? ` · ${nextRunLabel}` : ""}`
    : undefined;

  return (
    <SettingsBoxedControlItem
      title={t("project_settings.cycles.auto_schedule.heading")}
      description={t("project_settings.cycles.auto_schedule.description")}
      control={
        <div className="flex items-center gap-2">
          {!automation && !isLoading && (
            <Button
              variant="secondary"
              size="sm"
              stretch="auto"
              label={t("common.add")}
              onClick={() => setIsEditing(true)}
              disabled={isSaving}
            />
          )}
          {automation && (
            <>
              <Button
                variant="secondary"
                size="sm"
                stretch="auto"
                label={t("project_settings.cycles.auto_schedule.edit_button")}
                onClick={() => setIsEditing((editing) => !editing)}
                disabled={isSaving}
              />
              <Switch
                size="sm"
                checked={automation.is_enabled}
                onCheckedChange={(enabled) => void handleToggle(enabled)}
                disabled={isSaving}
                aria-label={t("project_settings.cycles.auto_schedule.heading")}
              />
            </>
          )}
        </div>
      }
      footer={
        summary || isEditing ? (
          <div className="flex flex-col gap-3 px-4 pb-4">
            {summary && !isEditing && <p className="text-caption-sm-regular text-tertiary">{summary}</p>}

            {isEditing && (
              <div className="flex flex-col gap-3">
                <InputField
                  size="lg"
                  orientation="vertical"
                  id="cycle-automation-settings-name"
                  type="text"
                  label={t("project_settings.cycles.auto_schedule.form.cycle_title.label")}
                  placeholder={t("project_settings.cycles.auto_schedule.form.cycle_title.placeholder")}
                  hint={t("project_settings.cycles.auto_schedule.form.cycle_title.tooltip")}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setError(undefined);
                  }}
                  error={error}
                />
                <InputField
                  size="lg"
                  orientation="vertical"
                  id="cycle-automation-settings-interval"
                  type="number"
                  min={1}
                  max={365}
                  label={t("project_settings.cycles.auto_schedule.form.cycle_duration.label")}
                  hint={intervalUnit}
                  value={String(intervalDays)}
                  onChange={(event) => {
                    setIntervalDays(Number(event.target.value));
                    setError(undefined);
                  }}
                />
                <div className="flex items-center justify-end gap-2">
                  {automation && (
                    <Button
                      variant="danger"
                      size="sm"
                      stretch="auto"
                      label={t("common.actions.delete")}
                      onClick={() => void handleDelete()}
                      disabled={isSaving}
                    />
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    stretch="auto"
                    label={t("common.cancel")}
                    onClick={() => setIsEditing(false)}
                    disabled={isSaving}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    stretch="auto"
                    label={t("common.save")}
                    onClick={() => void handleSubmit()}
                    loading={isSaving}
                  />
                </div>
              </div>
            )}
          </div>
        ) : undefined
      }
    />
  );
});
