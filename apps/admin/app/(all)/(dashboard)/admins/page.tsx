/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { observer } from "mobx-react";
// plane imports
import { Avatar } from "@makeplane/propel/components/avatar";
import { Badge } from "@makeplane/propel/components/badge";
import { Button } from "@makeplane/propel/components/button";
import { Icon } from "@makeplane/propel/components/icon";
import { UserPlusOutline } from "@makeplane/propel/icons";
import { ConfirmDialog } from "@plane/blocks/dialog";
import { Skeleton } from "@plane/blocks/skeleton";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { IInstanceAdmin } from "@plane/types";
import { cn, getFileURL } from "@plane/utils";
// components
import { PageWrapper } from "@/components/common/page-wrapper";
import { AddInstanceAdminModal } from "@/components/instance/add-admin-modal";
// hooks
import { useInstance, useUser } from "@/hooks/store";
// types
import type { Route } from "./+types/page";

const getAdminDisplayName = (admin: IInstanceAdmin) => {
  const user = admin.user_detail;
  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  return user?.display_name || fullName || user?.email || admin.user;
};

const getAdminInitials = (admin: IInstanceAdmin) => {
  const name = getAdminDisplayName(admin);
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
};

const InstanceAdminsPage = observer(function InstanceAdminsPage(_props: Route.ComponentProps) {
  // i18n
  const { t } = useTranslation();
  // store hooks
  const { instanceAdmins, fetchInstanceAdmins, removeInstanceAdmin } = useInstance();
  const { currentUser } = useUser();
  // states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [adminToRemove, setAdminToRemove] = useState<IInstanceAdmin | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  useEffect(() => {
    void fetchInstanceAdmins().catch(() => undefined);
  }, [fetchInstanceAdmins]);

  const handleRemoveAdmin = async () => {
    if (!adminToRemove) return;
    setIsRemoving(true);
    try {
      await removeInstanceAdmin(adminToRemove.id);
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("entity.remove.success", { entity: t("common.admins") }),
      });
      setAdminToRemove(null);
    } catch (err) {
      const errorResponse = err as { error?: string | string[] } | undefined;
      const message = Array.isArray(errorResponse?.error) ? errorResponse.error[0] : errorResponse?.error;
      setToast({
        type: "error",
        title: t("common.error.label"),
        message: message ?? t("common.instance_admins_remove_error"),
      });
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <PageWrapper
      header={{
        title: t("common.instance_admins_title"),
        description: t("common.instance_admins_description"),
        actions: (
          <Button
            variant="primary"
            size="md"
            stretch="auto"
            icon={<Icon icon={UserPlusOutline} />}
            label={t("common.instance_admins_add")}
            onClick={() => setIsAddModalOpen(true)}
          />
        ),
      }}
    >
      <div className="space-y-4">
        {instanceAdmins ? (
          instanceAdmins.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-subtle bg-layer-1">
              {instanceAdmins.map((admin, index) => {
                const displayName = getAdminDisplayName(admin);
                const isSelf = admin.user === currentUser?.id || admin.user_detail?.id === currentUser?.id;
                const avatarUrl =
                  admin.user_detail?.avatar_url && admin.user_detail.avatar_url !== ""
                    ? getFileURL(admin.user_detail.avatar_url)
                    : undefined;
                return (
                  <div
                    key={admin.id}
                    className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between", {
                      "border-t border-subtle": index > 0,
                    })}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        size="lg"
                        src={avatarUrl}
                        alt={displayName}
                        fallback={<span className="text-body-xs-medium uppercase">{getAdminInitials(admin)}</span>}
                      />
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <p className="truncate text-body-sm-medium text-primary">{displayName}</p>
                          {isSelf && <Badge variant="neutral" size="sm" label={t("common.you")} />}
                        </div>
                        {admin.user_detail?.email && (
                          <p className="truncate text-caption-sm-regular text-tertiary">{admin.user_detail.email}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="text-caption-sm-regular text-tertiary">{t("role_details.admin.title")}</span>
                      {!isSelf && (
                        <Button
                          variant="danger-outline"
                          size="sm"
                          stretch="auto"
                          label={t("common.remove")}
                          onClick={() => setAdminToRemove(admin)}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-subtle bg-layer-1 py-10 text-center text-body-sm-regular text-tertiary">
              {t("common.no_data_available")}
            </div>
          )
        ) : (
          <Skeleton className="space-y-3">
            <Skeleton.Item height="72px" width="100%" />
            <Skeleton.Item height="72px" width="100%" />
            <Skeleton.Item height="72px" width="100%" />
          </Skeleton>
        )}
      </div>

      <AddInstanceAdminModal isOpen={isAddModalOpen} onClose={() => setIsAddModalOpen(false)} />

      <ConfirmDialog
        isOpen={Boolean(adminToRemove)}
        handleClose={() => {
          if (!isRemoving) setAdminToRemove(null);
        }}
        handleSubmit={handleRemoveAdmin}
        isSubmitting={isRemoving}
        variant="danger"
        title={t("common.instance_admins_remove_title")}
        content={t("common.instance_admins_remove_confirmation", {
          name: adminToRemove ? getAdminDisplayName(adminToRemove) : "",
        })}
        primaryButtonText={{ loading: t("common.loading"), default: t("common.remove") }}
        secondaryButtonText={t("common.cancel")}
      />
    </PageWrapper>
  );
});

// i18n-ignore: static document title, matches the other admin page meta titles
export const meta: Route.MetaFunction = () => [{ title: "Instance Admins - God Mode" }];

export default InstanceAdminsPage;
