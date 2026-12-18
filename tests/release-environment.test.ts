import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { backendConfiguration, DEV_URL, PRODUCTION_URL } from '../src/lib/backend-environment';
import configure from '../app.config';

const key = 'sb_publishable_release_test_fixture';
it('resolves the Dev iPhone profile before remote EAS variables and without local dotenv', () => {
  const profile = JSON.parse(readFileSync('eas.json', 'utf8')).build.development;
  expect(profile.environment).toBe('development');
  expect(profile.distribution).toBe('internal');
  expect(profile.developmentClient).toBe(true);
  expect(profile.env.EXPO_NO_DOTENV).toBe('1');
  expect(profile.env.EXPO_PUBLIC_BACKEND_ENV).toBe('development');
  expect(profile.env.EXPO_PUBLIC_SUPABASE_URL).toBe(DEV_URL);
  expect(profile.env.EXPO_PUBLIC_SUPABASE_ANON_KEY).toMatch(/^sb_publishable_/);
  const script = `
    const configure = require('./app.config');
    const result = configure({config: require('./app.json').expo});
    const {backendConfiguration} = require('./src/lib/backend-environment');
    const backend = backendConfiguration(process.env.EXPO_PUBLIC_BACKEND_ENV,
      process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
    console.log(JSON.stringify({url: backend.config.url, bundle: result.ios.bundleIdentifier,
      pushDisabled: result.extra.langtifyDisableIosPush === true}));
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    env: { ...profile.env, EAS_BUILD_PROFILE: 'development' },
    encoding: 'utf8',
  });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    url: DEV_URL,
    bundle: 'com.langtify.app',
    pushDisabled: false,
  });
});
it('resolves Production from profile values alone before remote EAS variables are fetched', () => {
  const profile = JSON.parse(readFileSync('eas.json', 'utf8')).build.production;
  const script = `
    const configure = require('./app.config');
    const config = require('./app.json').expo;
    const result = configure({config});
    console.log(JSON.stringify({projectId: result.extra.eas.projectId, owner: result.owner}));
  `;
  const env = { ...profile.env, EAS_BUILD_PROFILE: 'production' };
  const result = spawnSync(process.execPath, ['-e', script], { env, encoding: 'utf8' });
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    projectId: '38e4505e-b9cf-42d0-a1b3-5e44a5186b65',
    owner: 'minhgank',
  });
  const missing = spawnSync(process.execPath, ['-e', script], {
    env: { ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' },
    encoding: 'utf8',
  });
  expect(missing.status).toBe(1);
  expect(missing.stderr).toContain('Production requires');
});
it('development accepts Dev and defaults to Dev when only a key is supplied', () => {
  expect(backendConfiguration('development', DEV_URL, key).config?.url).toBe(DEV_URL);
  expect(backendConfiguration(undefined, undefined, key).config?.url).toBe(DEV_URL);
});
it('development supports explicit local overrides for tests and CI', () => {
  expect(backendConfiguration('development', 'http://127.0.0.1:54321', key).config).not.toBeNull();
});
it('production accepts only the exact Production URL and publishable configuration', () => {
  expect(backendConfiguration('production', PRODUCTION_URL, key, true).config?.url).toBe(
    PRODUCTION_URL,
  );
});
it.each([
  DEV_URL,
  'http://localhost:54321',
  'http://127.0.0.1:54321',
  undefined,
  '',
  `${PRODUCTION_URL}/wrong`,
  `${PRODUCTION_URL}.attacker.test`,
  'https://other.supabase.co',
])('production rejects wrong or missing URL %s', (url) => {
  expect(() => backendConfiguration('production', url, key)).toThrow('Production requires');
});
it.each([undefined, '', 'sb_secret_fixture', 'service_role', 'header.payload.signature'])(
  'production rejects missing/non-publishable key %s',
  (value) => {
    expect(() => backendConfiguration('production', PRODUCTION_URL, value)).toThrow(
      'Production requires',
    );
  },
);
it('native release cannot fall back to development even with a valid Production URL', () => {
  expect(() => backendConfiguration(undefined, PRODUCTION_URL, key, true)).toThrow(
    'Release requires',
  );
  expect(() => backendConfiguration('development', DEV_URL, key, true)).toThrow('Release requires');
  expect(() => backendConfiguration('typo', DEV_URL, key)).toThrow('Invalid backend environment');
});
it('EAS production configuration fails before bundling even when mode is omitted', () => {
  const original = { ...process.env };
  try {
    process.env.EAS_BUILD_PROFILE = 'production';
    delete process.env.EXPO_PUBLIC_BACKEND_ENV;
    expect(() =>
      configure({
        config: { name: 'Langtify', slug: 'langtify' },
        projectRoot: process.cwd(),
        staticConfigPath: null,
        packageJsonPath: null,
      }),
    ).toThrow('Release requires');
  } finally {
    process.env = original;
  }
});
it('native guard fails safely for Dev, missing, skipped bundling and Personal Team inputs', () => {
  const env = {
    ...process.env,
    EXPO_NO_DOTENV: '1',
    EXPO_PUBLIC_BACKEND_ENV: 'production',
    EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: key,
    SKIP_BUNDLING: '',
    LANGTIFY_DISABLE_IOS_PUSH: '',
  };
  const invoke = (override: Partial<NodeJS.ProcessEnv>) =>
    spawnSync(process.execPath, ['scripts/check-release-env.cjs'], {
      encoding: 'utf8',
      env: { ...env, ...override },
    });
  expect(invoke({}).status).toBe(0);
  for (const override of [
    { EXPO_PUBLIC_SUPABASE_URL: DEV_URL },
    { EXPO_NO_DOTENV: '' },
    { EXPO_PUBLIC_SUPABASE_ANON_KEY: '' },
    { EXPO_PUBLIC_BACKEND_ENV: 'development' },
    { SKIP_BUNDLING: '1' },
    { LANGTIFY_DISABLE_IOS_PUSH: '1' },
  ]) {
    const result = invoke(override);
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain(key);
  }
});
it('iOS guard is installed at the native bundle boundary and is idempotent', () => {
  const output = execFileSync(
    process.execPath,
    [
      '-e',
      `
    const {guardIosProject}=require('./plugins/with-release-environment');
    const phase={name:'"Bundle React Native code and images"',shellScript:JSON.stringify('source .xcode.env.local\\n\u0060"$NODE_BINARY" --print "bundle"\u0060')};
    const project={hash:{project:{objects:{PBXShellScriptBuildPhase:{phase}}}}};
    guardIosProject(project);const once=phase.shellScript;guardIosProject(project);
    console.log(JSON.stringify({script:JSON.parse(phase.shellScript),idempotent:once===phase.shellScript}));
  `,
    ],
    { cwd: resolve('.'), encoding: 'utf8' },
  );
  const result: { script: string; idempotent: boolean } = JSON.parse(output);
  expect(result.idempotent).toBe(true);
  expect(result.script).toContain('check-release-env.cjs" || exit 1');
  expect(result.script.indexOf('source .xcode.env.local')).toBeLessThan(
    result.script.indexOf('check-release-env'),
  );
});
it('EAS store profile selects Production and disables dotenv fallback; development uses Debug', () => {
  const profiles = JSON.parse(readFileSync('eas.json', 'utf8')).build;
  expect(profiles.production.distribution).toBe('store');
  expect(profiles.production.env.EXPO_PUBLIC_BACKEND_ENV).toBe('production');
  expect(profiles.production.env.EXPO_PUBLIC_SUPABASE_URL).toBe(PRODUCTION_URL);
  expect(profiles.production.env.EXPO_NO_DOTENV).toBe('1');
  expect(profiles.development.ios.buildConfiguration).toBe('Debug');
  expect(profiles.development.android.gradleCommand).toBe(':app:assembleDebug');
});
it('the Android config mod installs one release-task guard and rejects unsupported Gradle syntax', () => {
  const output = execFileSync(
    process.execPath,
    [
      '-e',
      `
    (async()=>{
      const plugin=require('./plugins/with-release-environment');
      const config=plugin({name:'Fixture',slug:'fixture'});
      const run=config.mods.android.appBuildGradle;
      const first=await run({modResults:{language:'groovy',contents:'android {}'},modRequest:{}});
      const second=await run({...first,modRequest:{}});
      let rejected=false;
      try{await run({modResults:{language:'kotlin',contents:''},modRequest:{}})}catch{rejected=true}
      console.log(JSON.stringify({contents:first.modResults.contents,idempotent:first.modResults.contents===second.modResults.contents,rejected}));
    })().catch(()=>process.exit(1));
  `,
    ],
    { encoding: 'utf8' },
  );
  const result: { contents: string; idempotent: boolean; rejected: boolean } = JSON.parse(output);
  expect(result.idempotent).toBe(true);
  expect(result.rejected).toBe(true);
  expect(result.contents).toContain('pre.*ReleaseBuild');
  expect(result.contents).toContain('scripts/check-release-env.cjs');
  expect(result.contents).toContain('assertNormalExitValue()');
});

it.each([true, false])(
  'executes the iOS backend guard before a quoted=%s bundle command',
  (quoted) => {
    const invocation = '`"$NODE_BINARY" --print "process.env.BUNDLE_EXECUTABLE"`';
    const original = `${quoted ? `"${invocation}"` : invocation}\nprintf '%s\\n' fixture-bundle-ran`;
    const script = execFileSync(
      process.execPath,
      [
        '-e',
        `
    const {guardIosProject}=require('./plugins/with-release-environment');
    const phase={name:'Bundle React Native code and images',shellScript:JSON.stringify(${JSON.stringify(original)})};
    const project={hash:{project:{objects:{PBXShellScriptBuildPhase:{phase}}}}};
    guardIosProject(project);
    process.stdout.write(JSON.parse(phase.shellScript));
  `,
      ],
      { encoding: 'utf8' },
    );
    const env = {
      ...process.env,
      NODE_BINARY: process.execPath,
      PROJECT_ROOT: process.cwd(),
      CONFIGURATION: 'Release',
      BUNDLE_EXECUTABLE: '/usr/bin/true',
      EXPO_NO_DOTENV: '1',
      EXPO_PUBLIC_BACKEND_ENV: 'production',
      EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: key,
      SKIP_BUNDLING: '',
      LANGTIFY_DISABLE_IOS_PUSH: '',
    };
    const allowed = spawnSync('/bin/bash', ['-c', script], { env, encoding: 'utf8' });
    expect(allowed.status).toBe(0);
    expect(allowed.stdout).toContain('Langtify release backend verified');
    expect(allowed.stdout).toContain('fixture-bundle-ran');
    for (const url of [DEV_URL, 'http://localhost:54321', '']) {
      const denied = spawnSync('/bin/bash', ['-c', script], {
        env: { ...env, EXPO_PUBLIC_SUPABASE_URL: url },
        encoding: 'utf8',
      });
      expect(denied.status).toBe(1);
      expect(denied.stdout).not.toContain('fixture-bundle-ran');
      expect(denied.stderr).not.toContain(key);
    }
    const debug = spawnSync('/bin/bash', ['-c', script], {
      env: { ...env, CONFIGURATION: 'Debug', EXPO_PUBLIC_SUPABASE_URL: DEV_URL },
      encoding: 'utf8',
    });
    expect(debug.status).toBe(0);
    expect(debug.stdout).toContain('fixture-bundle-ran');
    expect(debug.stdout).not.toContain('Langtify release backend verified');
  },
);
