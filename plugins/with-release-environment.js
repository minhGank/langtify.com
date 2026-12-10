const { withXcodeProject, withAppBuildGradle } = require('expo/config-plugins');

const marker = '# Langtify release backend guard';
function guardIosProject(project) {
  const phases = project.hash.project.objects.PBXShellScriptBuildPhase;
  const phase = Object.values(phases).find(
    (p) =>
      p.name === '"Bundle React Native code and images"' ||
      p.name === 'Bundle React Native code and images',
  );
  if (!phase) throw new Error('Cannot install release backend guard: missing iOS bundle phase.');
  const script = JSON.parse(phase.shellScript);
  if (script.includes(marker)) return project;
  const invoke = '`"$NODE_BINARY" --print';
  const lines = script.split('\n');
  const indexes = lines.flatMap((line, index) => (line.includes(invoke) ? [index] : []));
  if (indexes.length !== 1) throw new Error('Cannot locate a unique Expo iOS bundle invocation.');
  const index = indexes[0];
  const invocation = lines[index].trimStart();
  if (!invocation.startsWith(invoke) && !invocation.startsWith(`"${invoke}`))
    throw new Error('Cannot safely locate the start of the Expo iOS bundle command.');
  // Expo quotes the executable substitution. Insert before the entire command,
  // never inside its quotes: otherwise the guard becomes part of a filename.
  lines.splice(
    index,
    0,
    `${marker}
if [ "$CONFIGURATION" != "Debug" ]; then
  "$NODE_BINARY" "$PROJECT_ROOT/scripts/check-release-env.cjs" || exit 1
fi
`,
  );
  phase.shellScript = JSON.stringify(lines.join('\n'));
  return project;
}
const gradleGuard = `
// Langtify release backend guard
tasks.configureEach { task ->
    if (task.name ==~ /pre.*ReleaseBuild/) {
        task.doFirst {
            providers.exec {
                workingDir rootProject.projectDir.parentFile
                commandLine "node", "scripts/check-release-env.cjs"
            }.result.get().assertNormalExitValue()
        }
    }
}
`;
/** @type {import('expo/config-plugins').ConfigPlugin} */
module.exports = (config) => {
  config = withXcodeProject(config, (mod) => {
    mod.modResults = guardIosProject(mod.modResults);
    return mod;
  });
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy')
      throw new Error('Review release guard for non-Groovy Gradle.');
    if (!mod.modResults.contents.includes('// Langtify release backend guard'))
      mod.modResults.contents += gradleGuard;
    return mod;
  });
};
module.exports.guardIosProject = guardIosProject;
