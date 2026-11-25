// .NET / Azure Functions: local secrets, machine-specific settings, and the
// solution rules for the folder step. Delete this file, dotnet-scope.js and their
// lines in profiles/index.js to drop the .NET behaviour.
import { solutionModules, dotnetNeeds } from "./dotnet-scope.js";

export default {
  id: "dotnet",
  title: ".NET / Azure Functions",
  match: ({ files, tree }) => [...(files ?? []), ...(tree ?? [])].some((f) => /\.(sln|slnx|csproj|fsproj|vbproj)$/i.test(f)),
  items: [
    { path: "local.settings.json", how: "copy", note: "secrets: copied, so edits stay in this worktree" },
    { path: "appsettings.Development.json", how: "copy" },
    { path: ".env", how: "copy" },
  ],
  // The folder step's rules for this stack: one module per solution (and per
  // project folder when there is no solution), plus the folders a selection
  // still depends on through ProjectReference.
  modules: solutionModules,
  needs: dotnetNeeds,
};
