// 建筑 style -> 建模函数。新增或精细化某栋建筑时，在 styles/ 下加文件并在这里登记。
import { buildLibrary } from './styles/library.js';
import { buildWanghaiCanteen } from './styles/wanghaiCanteen.js';
import { buildTinghaiCanteen } from './styles/tinghaiCanteen.js';
import { buildCourtyard, buildUShape, buildHShape, buildDormCluster, buildBlock } from './styles/typologies.js';
import { buildSportsHall } from './styles/sportsHall.js';
import { buildStadium } from './styles/stadium.js';
import { buildPier } from './styles/pier.js';
import { buildPlaza } from './styles/plaza.js';
import { buildGate } from './styles/gate.js';

export const STYLE_BUILDERS = {
  'library': buildLibrary,
  'wanghai-canteen': buildWanghaiCanteen,
  'tinghai-canteen': buildTinghaiCanteen,
  'courtyard': buildCourtyard,
  'u-shape': buildUShape,
  'h-shape': buildHShape,
  'dorm-cluster': buildDormCluster,
  'block': buildBlock,
  'sports-hall': buildSportsHall,
  'stadium': buildStadium,
  'pier': buildPier,
  'plaza': buildPlaza,
  'gate': buildGate,
};
