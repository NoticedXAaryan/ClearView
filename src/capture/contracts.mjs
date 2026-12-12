// Compare a response with its declared OpenAPI schema. Values are never returned, only declared field names and types.
const LIMIT = 20;
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

function resolve(schema, document, depth = 0) {
  if (!schema?.$ref || depth > 10) return schema;
  if (!schema.$ref.startsWith('#/')) return null;
  const target = schema.$ref.slice(2).split('/').reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], document);
  return resolve(target, document, depth + 1);
}

export function compareShape(schema, value, document = {}, field = '', depth = 0, found = []) {
  schema = resolve(schema, document);
  if (!schema || depth > 5 || found.length >= LIMIT) return found;
  if (schema.allOf) { for (const part of schema.allOf) compareShape(part, value, document, field, depth + 1, found); return found; }
  if (schema.oneOf || schema.anyOf) return found; // alternatives are not judged
  const types = [schema.type ?? (schema.properties ? 'object' : [])].flat().concat(schema.nullable ? 'null' : []);
  const observed = typeOf(value);
  if (types.length && !types.includes(observed) && !(observed === 'integer' && types.includes('number'))) {
    found.push({ field: field || '(response)', expected: types.join(' or '), observed });
    return found;
  }
  if (observed === 'object') for (const [name, child] of Object.entries(schema.properties ?? {})) {
    const at = field ? `${field}.${name}` : name;
    if (!Object.hasOwn(value, name)) { if (schema.required?.includes(name)) found.push({ field: at, expected: [resolve(child, document)?.type ?? 'a value'].flat().join(' or '), observed: 'missing' }); } else compareShape(child, value[name], document, at, depth + 1, found);
  }
  if (observed === 'array' && schema.items && value.length) compareShape(schema.items, value[0], document, `${field}[]`, depth + 1, found);
  return found;
}
