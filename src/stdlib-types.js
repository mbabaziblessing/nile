'use strict';

const any = { kind: 'any' };
const number = { kind: 'number' };
const string = { kind: 'string' };
const bool = { kind: 'bool' };
const none = { kind: 'none' };

function list(item = any) {
  return { kind: 'list', item };
}

function task(value = any) {
  return { kind: 'task', value };
}

function object(fields) {
  return { kind: 'object', fields };
}

function functionType(parameters, result = any) {
  return { kind: 'function', parameters, result };
}

function result(value = any, error = any) {
  const type = {
    kind: 'enum',
    name: 'Result',
    identity: 'nile::Result',
    typeArguments: [value, error],
    variants: new Map(),
  };
  type.variants.set('Ok', {
    name: 'Ok',
    fields: [{ name: 'value', type: value, hasDefault: false }],
    enumType: type,
  });
  type.variants.set('Err', {
    name: 'Err',
    fields: [{ name: 'error', type: error, hasDefault: false }],
    enumType: type,
  });
  return type;
}

function signature(parameters, result, minArgs = parameters.length, maxArgs = parameters.length) {
  return { parameters, result, minArgs, maxArgs };
}

const typeVariable = { kind: 'typevar', name: 'T' };
const allSignature = signature([list(task(typeVariable))], task(list(typeVariable)));
allSignature.generic = true;
const allResultsSignature = signature(
  [list(task(typeVariable))],
  task(list(result(typeVariable, string))),
);
allResultsSignature.generic = true;
const raceSignature = signature([list(task(typeVariable))], task(typeVariable));
raceSignature.generic = true;

const stdlibTypes = Object.freeze({
  print: signature([any], none, 0, Infinity),
  len: signature([any], number),
  range: signature([number, number], list(number), 1, 2),
  str: signature([any], string),
  num: signature([any], number),
  keys: signature([any], list(string)),
  values: signature([any], list(any)),
  to_json: signature([any], string),
  to_object: signature([list(list(any))], { kind: 'map', key: string, value: any }),
  from_json: signature([string], any),
  upper: signature([string], string),
  lower: signature([string], string),
  trim: signature([string], string),
  split: signature([string, string], list(string)),
  join: signature([list(any), string], string),
  replace: signature([string, string, string], string),
  starts_with: signature([string, string], bool),
  ends_with: signature([string, string], bool),
  sorted: signature([list(any)], list(any)),
  reverse: signature([list(any)], list(any)),
  sum: signature([list(number)], number),
  min: signature([list(any)], any),
  max: signature([list(any)], any),
  first: signature([list(any)], any),
  last: signature([list(any)], any),
  unique: signature([list(any)], list(any)),
  map: signature([list(any), functionType([any])], list(any)),
  filter: signature([list(any), functionType([any])], list(any)),
  find: signature([list(any), functionType([any])], any),
  equals: signature([any, any], bool),
  is_ok: signature([result()], bool),
  is_err: signature([result()], bool),
  unwrap: signature([result()], any),
  unwrap_or: signature([result(), any], any),
  attempt: signature([any, any], result(any, string), 1, Infinity),
  abs: signature([number], number),
  round: signature([number], number),
  floor: signature([number], number),
  ceil: signature([number], number),
  sqrt: signature([number], number),
  pow: signature([number, number], number),
  random: signature([], number),
  random_int: signature([number, number], number),
  now: signature([], number),
  today: signature([], string),
  sleep: signature([number], task(none)),
  all: allSignature,
  all_results: allResultsSignature,
  race: raceSignature,
  read_file: signature([string], string),
  write_file: signature([string, string], none),
  append_file: signature([string, string], none),
  file_exists: signature([string], bool),
  list_files: signature([string], list(string)),
  make_folder: signature([string], none),
  delete_file: signature([string], none),
  get: signature([string, any], object({ status: number, ok: bool, data: any }), 1, 2),
  post: signature([string, any, any], object({ status: number, ok: bool, data: any }), 2, 3),
});

const stdlibValues = Object.freeze({
  PI: number,
});

module.exports = {
  stdlibTypes,
  stdlibValues,
  any,
  number,
  string,
  bool,
  none,
  list,
  task,
  object,
  functionType,
  result,
};
