import type { EnvironmentId, GenticApp } from "@gentic/contracts";
import { T, useGT } from "gt-react";
import { EllipsisIcon, HistoryIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { GenticAppVersionsDialog } from "./GenticAppVersionsDialog";

export function GenticAppMenu({
  environmentId,
  app,
}: {
  readonly environmentId: EnvironmentId;
  readonly app: GenticApp;
}) {
  const gt = useGT();
  const [versionsOpen, setVersionsOpen] = useState(false);
  return (
    <>
      {/* Modal, because a click inside the app's frame never reaches this page to close it. */}
      <Menu modal>
        <MenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={gt`App options`} />}
        >
          <EllipsisIcon aria-hidden />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuItem onClick={() => setVersionsOpen(true)}>
            <HistoryIcon aria-hidden />
            <T>Versions</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <GenticAppVersionsDialog
        environmentId={environmentId}
        app={app}
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
      />
    </>
  );
}
