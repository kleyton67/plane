/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useRef } from "react";
import { observer } from "mobx-react";
import { useParams } from "next/navigation";
// plane imports
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { AddOutline, PagesOutline } from "@makeplane/propel/icons";
import { Logo } from "@plane/blocks/emoji-icon-picker";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import { getPageName } from "@plane/utils";
// components
import { ListItem } from "@/components/core/list";
import { BlockItemAction } from "@/components/pages/list/block-item-action";
// hooks
import { useAppRouter } from "@/hooks/use-app-router";
import { usePlatformOS } from "@/hooks/use-platform-os";
// plane web hooks
import type { EPageStoreType } from "@/hooks/store";
import { usePage, usePageStore } from "@/hooks/store";

type TPageListBlock = {
  pageId: string;
  storeType: EPageStoreType;
};

export const PageListBlock = observer(function PageListBlock(props: TPageListBlock) {
  const { pageId, storeType } = props;
  // refs
  const parentRef = useRef(null);
  // hooks
  const page = usePage({
    pageId,
    storeType,
  });
  const { t } = useTranslation();
  const router = useAppRouter();
  const { workspaceSlug, projectId } = useParams();
  const { canCurrentUserCreatePage, createPage } = usePageStore(storeType);
  const { isMobile } = usePlatformOS();
  // handle page check
  if (!page) return null;
  // derived values
  const { name, logo_props, getRedirectionLink } = page;

  // A page can be nested: create a child directly from the row and open it.
  const handleAddChildPage = async () => {
    if (!page.id) return;
    try {
      const created = await createPage({ parent: page.id, access: page.access });
      if (created?.id) router.push(`/${workspaceSlug}/projects/${projectId}/pages/${created.id}`);
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("common.errors.default.message"),
      });
    }
  };

  return (
    <ListItem
      prependTitleElement={
        <span className="grid size-6 shrink-0 place-items-center">
          {logo_props?.in_use ? (
            <Logo logo={logo_props} size={16} type="lucide" />
          ) : (
            <PagesOutline className="size-4 text-tertiary" />
          )}
        </span>
      }
      title={getPageName(name)}
      leftElementClassName="gap-2"
      itemLink={getRedirectionLink()}
      actionableItems={<BlockItemAction page={page} parentRef={parentRef} storeType={storeType} />}
      quickActionElement={
        canCurrentUserCreatePage ? (
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={`${t("common.add")} ${t("common.page")}`}
            icon={<Icon icon={AddOutline} />}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              void handleAddChildPage();
            }}
          />
        ) : undefined
      }
      isMobile={isMobile}
      parentRef={parentRef}
    />
  );
});
