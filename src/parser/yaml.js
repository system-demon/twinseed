/**
 * js-yaml 5 entry point for Twinseed.
 *
 * v5 dropped the ESM default export and the YAML 1.1 default schema.
 * Load with YAML 1.2 CORE_SCHEMA plus the v4 tags Twinseed still wants:
 * `<<` merge keys and `!!binary`. Unquoted timestamps stay strings.
 */

import {
  CORE_SCHEMA,
  binaryTag,
  dump as yamlDump,
  load as yamlLoad,
  mergeTag,
} from 'js-yaml';

const LOAD_SCHEMA = CORE_SCHEMA.withTags(mergeTag, binaryTag);

/**
 * Parse a YAML document. Empty input stays `undefined`, matching js-yaml 4,
 * so callers can keep the existing "seed root must be a mapping" error.
 * @param {string} source
 * @returns {unknown}
 */
export function load(source) {
  if (typeof source === 'string' && source.trim() === '') {
    return undefined;
  }
  return yamlLoad(source, { schema: LOAD_SCHEMA });
}

/**
 * Serialize a resolved tree for `--emit resolved`.
 * @param {unknown} data
 * @returns {string}
 */
export function dump(data) {
  return yamlDump(data);
}
