import {
  GENTIC_PROJECT_FILE_NAME,
  type EnvironmentId,
  type GenticProjectFile,
  type GenticProjectFileScript,
} from "@gentic/contracts";
import { parseGenticProjectFile } from "@gentic/shared/genticProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<GenticProjectFileScript> = [];

export interface GenticProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: GenticProjectFile | null;
  scripts: ReadonlyArray<GenticProjectFileScript>;
  refresh: () => void;
}

export function useGenticProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): GenticProjectFileState {
  const query = useProjectFileQuery(
    environmentId,
    cwd ?? "",
    GENTIC_PROJECT_FILE_NAME,
    cwd !== null,
  );
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending = query.isPending;
  const refresh = query.refresh;
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
      refresh,
    } as const;
  }
  const file = parseGenticProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS, refresh } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS, refresh } as const;
}
