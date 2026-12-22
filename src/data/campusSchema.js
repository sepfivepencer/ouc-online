// campus.json 的 JSON Schema（draft-07）。体素化、缓存、内置数据都以它为准。
const point = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const ring = { type: 'array', items: point, minItems: 3 };

export const CAMPUS_SCHEMA_VERSION = 1;

export const BUILDING_KINDS = [
  'teaching',
  'dormitory',
  'library',
  'sports',
  'canteen',
  'office',
  'residential',
  'other',
];
export const AREA_KINDS = ['grass', 'forest', 'garden', 'water', 'pitch', 'track', 'plaza', 'parking', 'sand'];
export const ROAD_KINDS = ['major', 'minor', 'service', 'path', 'steps'];
export const ROOF_SHAPES = [
  'flat',
  'gabled',
  'hipped',
  'half_hipped',
  'pyramidal',
  'cone',
  'dome',
  'onion',
  'skillion',
  'round',
  'gambrel',
  'mansard',
];
const colour = { type: 'string', pattern: '^#[0-9a-f]{6}$' };

export const campusSchema = {
  $id: 'https://gtaschool.tech/schema/campus.json',
  type: 'object',
  required: [
    'version',
    'id',
    'name',
    'origin',
    'bounds',
    'attribution',
    'buildings',
    'roads',
    'areas',
    'waterways',
    'trees',
  ],
  additionalProperties: false,
  properties: {
    version: { const: CAMPUS_SCHEMA_VERSION },
    id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]*$' },
    name: { type: 'string', minLength: 1 },
    city: { type: 'string' },
    country: { type: 'string' },
    osm: {
      type: 'object',
      required: ['type', 'id'],
      properties: { type: { enum: ['node', 'way', 'relation'] }, id: { type: 'integer' } },
    },
    origin: {
      type: 'object',
      required: ['lat', 'lon'],
      properties: {
        lat: { type: 'number', minimum: -90, maximum: 90 },
        lon: { type: 'number', minimum: -180, maximum: 180 },
      },
    },
    bounds: {
      type: 'object',
      required: ['minX', 'minZ', 'maxX', 'maxZ'],
      properties: {
        minX: { type: 'number' },
        minZ: { type: 'number' },
        maxX: { type: 'number' },
        maxZ: { type: 'number' },
      },
    },
    clamped: { type: 'boolean' },
    attribution: { type: 'string' },
    fetchedAt: { type: 'string' },
    converterVersion: { type: 'integer', minimum: 1 },
    buildings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'kind', 'levels', 'height', 'footprint'],
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          osmId: { type: 'string' },
          name: { type: 'string' },
          kind: { enum: BUILDING_KINDS },
          levels: { type: 'integer', minimum: 1, maximum: 120 },
          levelsEstimated: { type: 'boolean' },
          height: { type: 'number', exclusiveMinimum: 0 },
          minHeight: { type: 'number', minimum: 0 },
          roofShape: { enum: ROOF_SHAPES },
          roofEstimated: { type: 'boolean' },
          roofHeight: { type: 'number', exclusiveMinimum: 0 },
          roofDirection: { type: 'number', minimum: 0, maximum: 360 },
          roofAcross: { type: 'boolean' },
          roofColour: colour,
          wallColour: colour,
          part: { type: 'boolean' },
          footprint: ring,
          holes: { type: 'array', items: ring },
        },
      },
    },
    roads: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'kind', 'width', 'points'],
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          kind: { enum: ROAD_KINDS },
          width: { type: 'number', exclusiveMinimum: 0 },
          points: { type: 'array', items: point, minItems: 2 },
        },
      },
    },
    areas: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'kind', 'polygon'],
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          kind: { enum: AREA_KINDS },
          polygon: ring,
          holes: { type: 'array', items: ring },
        },
      },
    },
    waterways: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id', 'width', 'points'],
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          width: { type: 'number', exclusiveMinimum: 0 },
          points: { type: 'array', items: point, minItems: 2 },
        },
      },
    },
    trees: { type: 'array', items: point },
  },
};
