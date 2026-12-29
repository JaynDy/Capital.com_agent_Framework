// Small helper to read command line options.
//   --team 1 --team 2  or  --team 1,2
//   --id "Web 637"     or  --id "Web 637,Loc 664"
//   --dry-run          (flag)
// Everything after "--" is returned in `rest`.

export function parseArgs(argv, { lists = [], flags = [], values = [] } = {}) {
  const options = { rest: [] };
  for (const name of lists) options[name] = [];
  for (const name of flags) options[name] = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      options.rest = argv.slice(i + 1);
      break;
    }
    if (!arg.startsWith('--')) throw new Error(`Unknown argument "${arg}"`);
    const [rawName, inlineValue] = arg.slice(2).split(/=(.*)/s);
    const name = rawName.replace(/-([a-z])/g, (_, c) => c.toUpperCase()); // dry-run -> dryRun

    if (flags.includes(name)) {
      options[name] = true;
      continue;
    }
    const value = inlineValue ?? argv[++i];
    if (value === undefined) throw new Error(`Option --${rawName} needs a value`);
    if (lists.includes(name)) {
      options[name].push(...value.split(',').map((v) => v.trim()).filter(Boolean));
    } else if (values.includes(name)) {
      options[name] = value;
    } else {
      throw new Error(`Unknown option --${rawName}`);
    }
  }
  return options;
}
