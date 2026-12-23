import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentProject } from "@gentic/client-runtime/state/models";
import type { EnvironmentConnectionPhase } from "@gentic/client-runtime/connection";
import { EnvironmentId } from "@gentic/contracts";
import { pullRequestFallbackEnvironment } from "./pullRequestEnvironmentFallback";

const project = (environmentId: string, id: string, canonicalKey: string) =>
  ({
    environmentId,
    id,
    repositoryIdentity: { canonicalKey },
  }) as unknown as EnvironmentProject;

const projects = [
  project("laptop", "gentic", "github.com/kprovorov/gentic3"),
  project("desktop", "other", "github.com/kprovorov/other"),
  project("server", "gentic-copy", "github.com/kprovorov/gentic3"),
];
const target = {
  environmentId: "laptop",
  projectId: "gentic",
  repository: "kprovorov/gentic3",
  host: "github.com",
};
const environment = (
  environmentId: string,
  connectionState: EnvironmentConnectionPhase = "connected",
  isEnabled = true,
) => ({ environmentId: EnvironmentId.make(environmentId), connectionState, isEnabled });

describe("pullRequestFallbackEnvironment", () => {
  it("moves to a connected copy of the repository when the original is down", () => {
    expect(
      pullRequestFallbackEnvironment(target, projects, [
        environment("desktop"),
        environment("server"),
      ]),
    ).toEqual({ environmentId: "server", projectId: "gentic-copy" });
  });

  it("stays put while the original is connected or nothing else holds the repository", () => {
    expect(
      pullRequestFallbackEnvironment(target, projects, [
        environment("laptop"),
        environment("server"),
      ]),
    ).toBe(null);
    expect(pullRequestFallbackEnvironment(target, projects, [environment("desktop")])).toBe(null);
  });
});
