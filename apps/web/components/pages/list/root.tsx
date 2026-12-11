/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useParams } from "next/navigation";
import useSWR from "swr";
// types
import type { TPageNavigationTabs } from "@plane/types";
// components
import { ListLayout } from "@/components/core/list";
// plane web hooks
import type { EPageStoreType } from "@/hooks/store";
import { usePageStore } from "@/hooks/store";
// services
import { ProjectPageService } from "@/services/page";
// local imports
import { PageListBlock } from "./block";
import { PagesTree } from "./tree";

const projectPageService = new ProjectPageService();

type TPagesListRoot = {
  pageType: TPageNavigationTabs;
  storeType: EPageStoreType;
};

export const PagesListRoot = observer(function PagesListRoot(props: TPagesListRoot) {
  const { pageType, storeType } = props;
  // router params
  const { workspaceSlug, projectId } = useParams();
  // store hooks
  const { getCurrentProjectFilteredPageIdsByTab } = usePageStore(storeType);
  // derived values
  const filteredPageIds = getCurrentProjectFilteredPageIdsByTab(pageType);
  // The tree is fetched separately: the list endpoint returns root pages only, and
  // children are needed to render the hierarchy.
  const { data: treePages, mutate } = useSWR(
    workspaceSlug && projectId ? `PROJECT_PAGES_TREE_${projectId}` : null,
    () => projectPageService.fetchTree(workspaceSlug?.toString() ?? "", projectId?.toString() ?? ""),
    { revalidateOnFocus: true }
  );

  if (!filteredPageIds) return <></>;

  const hasNestedPages = !!treePages?.some((page) => !!page.parent);

  if (hasNestedPages && treePages && workspaceSlug && projectId) {
    return (
      <PagesTree
        workspaceSlug={workspaceSlug.toString()}
        projectId={projectId.toString()}
        storeType={storeType}
        rootPageIds={filteredPageIds}
        pages={treePages}
        onChanged={() => void mutate()}
      />
    );
  }

  return (
    <ListLayout>
      {filteredPageIds.map((pageId) => (
        <PageListBlock key={pageId} pageId={pageId} storeType={storeType} />
      ))}
    </ListLayout>
  );
});
