/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import { observer } from "mobx-react";
import Link from "next/link";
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
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import {
  AddOutline,
  ChevronDownOutline,
  ChevronRightOutline,
  ExportOutline,
  PagesOutline,
} from "@makeplane/propel/icons";
import { Logo } from "@plane/blocks/emoji-icon-picker";
import { setToast } from "@plane/blocks/toast";
import { EUserPermissions } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { TPage } from "@plane/types";
import { cn, getPageName } from "@plane/utils";
// components
import { ListLayout } from "@/components/core/list";
// hooks
import type { EPageStoreType } from "@/hooks/store";
import { usePageStore } from "@/hooks/store";
import { useUser, useUserPermissions } from "@/hooks/store/user";
import { useAppRouter } from "@/hooks/use-app-router";
// services
import { ProjectPageService } from "@/services/page";

const projectPageService = new ProjectPageService();

type Props = {
  workspaceSlug: string;
  projectId: string;
  storeType: EPageStoreType;
  /** Root pages in the order the list would show them (already filtered and sorted). */
  rootPageIds: string[];
  pages: TPage[];
  onChanged: () => void;
};

const getDepth = (page: TPage, pagesById: Map<string, TPage>): number => {
  let depth = 0;
  let current: TPage | undefined = page;
  while (current?.parent) {
    depth += 1;
    current = pagesById.get(current.parent);
  }
  return depth;
};

/** Page ids that cannot become the parent of `page`: itself and its descendants. */
const getForbiddenParents = (page: TPage, pages: TPage[]): Set<string> => {
  const forbidden = new Set<string>();
  if (!page.id) return forbidden;
  forbidden.add(page.id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of pages) {
      if (candidate.id && candidate.parent && forbidden.has(candidate.parent) && !forbidden.has(candidate.id)) {
        forbidden.add(candidate.id);
        changed = true;
      }
    }
  }
  return forbidden;
};

type MoveModalProps = {
  isOpen: boolean;
  onClose: () => void;
  workspaceSlug: string;
  projectId: string;
  page: TPage;
  pages: TPage[];
  onMoved: () => void;
};

const MovePageModal = observer(function MovePageModal(props: MoveModalProps) {
  const { isOpen, onClose, workspaceSlug, projectId, page, pages, onMoved } = props;
  // i18n
  const { t } = useTranslation();
  // states
  const [parentId, setParentId] = useState<string | null>(page.parent ?? null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // derived values
  const pagesById = useMemo(() => new Map(pages.map((item) => [item.id ?? "", item])), [pages]);
  const forbidden = useMemo(() => getForbiddenParents(page, pages), [page, pages]);
  const candidates = pages.filter((item) => item.id && !forbidden.has(item.id));

  const handleSubmit = async () => {
    if (!page.id) return;
    setIsSubmitting(true);
    try {
      await projectPageService.reparent(workspaceSlug, projectId, page.id, { parent_id: parentId });
      setToast({
        type: "success",
        title: t("common.success"),
        message: t("page_actions.move_page.toasts.success.message"),
      });
      onMoved();
      onClose();
    } catch {
      setToast({
        type: "error",
        title: t("common.error"),
        message: t("page_actions.move_page.toasts.error.message"),
      });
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
        <DialogMain>
          <DialogHeader>
            <DialogHeading>
              <DialogTitle>{t("page_actions.move_page.submit_button.default")}</DialogTitle>
            </DialogHeading>
          </DialogHeader>
          <DialogBody>
            <p className="mb-2 text-caption-sm-regular text-tertiary">{t("common.parent")}</p>
            <div className="flex max-h-80 flex-col overflow-y-auto rounded-md border border-subtle">
              <button
                type="button"
                className={cn(
                  "flex h-9 w-full shrink-0 items-center px-3 text-left text-body-xs-regular text-primary hover:bg-layer-1-hover",
                  { "bg-layer-transparent-selected": parentId === null }
                )}
                onClick={() => setParentId(null)}
              >
                {t("common.none")}
              </button>
              {candidates.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  className={cn(
                    "flex h-9 w-full shrink-0 items-center gap-2 px-3 text-left text-body-xs-regular text-primary hover:bg-layer-1-hover",
                    { "bg-layer-transparent-selected": parentId === candidate.id }
                  )}
                  style={{ paddingLeft: 12 + getDepth(candidate, pagesById) * 16 }}
                  onClick={() => setParentId(candidate.id ?? null)}
                >
                  <PagesOutline className="size-4 shrink-0 text-tertiary" />
                  <span className="truncate">{getPageName(candidate.name)}</span>
                </button>
              ))}
            </div>
          </DialogBody>
        </DialogMain>
        <DialogActions>
          <Button
            variant="secondary"
            size="md"
            stretch="auto"
            label={t("common.cancel")}
            onClick={onClose}
            disabled={isSubmitting}
          />
          <Button
            variant="primary"
            size="md"
            stretch="auto"
            label={t("page_actions.move_page.submit_button.default")}
            onClick={() => void handleSubmit()}
            loading={isSubmitting}
            disabled={parentId === (page.parent ?? null)}
          />
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
});

type RowProps = {
  workspaceSlug: string;
  projectId: string;
  page: TPage;
  depth: number;
  pagesById: Map<string, TPage>;
  childrenByParent: Map<string, TPage[]>;
  collapsed: Set<string>;
  onToggle: (pageId: string) => void;
  onAddChild: (page: TPage) => void;
  onMove: (page: TPage) => void;
  canAddPage: boolean;
  canMovePage: (page: TPage) => boolean;
};

const PageTreeRow = observer(function PageTreeRow(props: RowProps) {
  const {
    workspaceSlug,
    projectId,
    page,
    depth,
    pagesById,
    childrenByParent,
    collapsed,
    onToggle,
    onAddChild,
    onMove,
    canAddPage,
    canMovePage,
  } = props;
  // i18n
  const { t } = useTranslation();
  // derived values
  const children = page.id ? (childrenByParent.get(page.id) ?? []) : [];
  const hasChildren = children.length > 0;
  const isCollapsed = page.id ? collapsed.has(page.id) : false;
  const pageName = getPageName(page.name);

  return (
    <>
      <div
        className="group flex h-9 w-full items-center gap-1 rounded-sm pr-2 hover:bg-layer-1-hover"
        style={{ paddingLeft: 8 + depth * 16 }}
      >
        {hasChildren ? (
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={pageName}
            aria-expanded={!isCollapsed}
            icon={<Icon icon={isCollapsed ? ChevronRightOutline : ChevronDownOutline} />}
            onClick={() => page.id && onToggle(page.id)}
          />
        ) : (
          <span className="size-6 shrink-0" />
        )}
        <Link
          href={`/${workspaceSlug}/projects/${projectId}/pages/${page.id}`}
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          <span className="grid size-6 shrink-0 place-items-center">
            {page.logo_props?.in_use ? (
              <Logo logo={page.logo_props} size={16} type="lucide" />
            ) : (
              <PagesOutline className="size-4 text-tertiary" />
            )}
          </span>
          <span className="truncate text-body-xs-medium text-primary">{pageName}</span>
        </Link>
        {canAddPage && (
          <span className="opacity-0 group-hover:opacity-100">
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={`${t("common.add")} ${t("common.page")}`}
              icon={<Icon icon={AddOutline} />}
              onClick={() => onAddChild(page)}
            />
          </span>
        )}
        {canMovePage(page) && (
          <span className="opacity-0 group-hover:opacity-100">
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={t("page_actions.move_page.submit_button.default")}
              icon={<Icon icon={ExportOutline} />}
              onClick={() => onMove(page)}
            />
          </span>
        )}
      </div>
      {!isCollapsed &&
        children.map((child) => (
          <PageTreeRow
            key={child.id}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            page={child}
            depth={depth + 1}
            pagesById={pagesById}
            childrenByParent={childrenByParent}
            collapsed={collapsed}
            onToggle={onToggle}
            onAddChild={onAddChild}
            onMove={onMove}
            canAddPage={canAddPage}
            canMovePage={canMovePage}
          />
        ))}
    </>
  );
});

/** Nested view of the pages of a project, rendered when at least one page has a parent. */
export const PagesTree = observer(function PagesTree(props: Props) {
  const { workspaceSlug, projectId, storeType, rootPageIds, pages, onChanged } = props;
  // i18n
  const { t } = useTranslation();
  // router
  const router = useAppRouter();
  // store hooks
  const { canCurrentUserCreatePage, createPage } = usePageStore(storeType);
  const { data: currentUser } = useUser();
  const { getProjectRoleByWorkspaceSlugAndProjectId } = useUserPermissions();
  // states
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [movingPage, setMovingPage] = useState<TPage | null>(null);
  // derived values
  const pagesById = useMemo(() => new Map(pages.map((page) => [page.id ?? "", page])), [pages]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string, TPage[]>();
    for (const page of pages) {
      if (!page.parent) continue;
      const siblings = map.get(page.parent) ?? [];
      siblings.push(page);
      map.set(page.parent, siblings);
    }
    return map;
  }, [pages]);
  const isProjectAdmin = getProjectRoleByWorkspaceSlugAndProjectId(workspaceSlug, projectId) === EUserPermissions.ADMIN;

  const handleToggle = (pageId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const handleAddChild = async (page: TPage) => {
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

  const canMovePage = (page: TPage) => isProjectAdmin || (!!page.owned_by && page.owned_by === currentUser?.id);

  const rootPages = rootPageIds.map((pageId) => pagesById.get(pageId)).filter((page): page is TPage => !!page);

  return (
    <>
      <ListLayout>
        {rootPages.map((page) => (
          <PageTreeRow
            key={page.id}
            workspaceSlug={workspaceSlug}
            projectId={projectId}
            page={page}
            depth={0}
            pagesById={pagesById}
            childrenByParent={childrenByParent}
            collapsed={collapsed}
            onToggle={handleToggle}
            onAddChild={(target) => void handleAddChild(target)}
            onMove={setMovingPage}
            canAddPage={canCurrentUserCreatePage}
            canMovePage={canMovePage}
          />
        ))}
      </ListLayout>
      {movingPage && (
        <MovePageModal
          isOpen={!!movingPage}
          onClose={() => setMovingPage(null)}
          workspaceSlug={workspaceSlug}
          projectId={projectId}
          page={movingPage}
          pages={pages}
          onMoved={onChanged}
        />
      )}
    </>
  );
});
