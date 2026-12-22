// 外墙编号约定：tile = FACADE + 窗型 * 4 + 墙面材质。窗户由着色器画（带深度的窗洞、窗框、玻璃反光、夜里亮灯），不占三角形。
export const FACADE = 64;
export const WALL_PATTERN = { plaster: 0, brick: 1, stone: 2 };

/**
 * 每种建筑的立面：bay 开间（米），w / h 窗洞宽高（w、h < 1 表示占开间 / 层高的比例），y 窗台高（占层高的比例），
 * mull 竖梃间距（米），belt 每层腰线，margin 墙端留白
 */
export const FACADE_STYLE = {
  teaching:    { id: 0, bay: 3.8, w: 0.74, h: 0.56, y: 0.25, mull: 0.95, belt: 1 },
  dormitory:   { id: 1, bay: 3.3, w: 0.56, h: 0.58, y: 0.22, mull: 0.9, belt: 1 },
  library:     { id: 2, bay: 3.0, w: 0.62, h: 0.76, y: 0.12, mull: 1.0, belt: 0 },
  sports:      { id: 3, bay: 4.4, w: 0.86, h: 0.4, y: 0.48, mull: 1.2, belt: 0 },
  canteen:     { id: 4, bay: 4.2, w: 0.82, h: 0.66, y: 0.16, mull: 1.3, belt: 1 },
  office:      { id: 5, bay: 3.5, w: 0.86, h: 0.52, y: 0.27, mull: 1.1, belt: 1 },
  residential: { id: 6, bay: 3.6, w: 0.48, h: 0.5, y: 0.28, mull: 0.85, belt: 1 },
  other:       { id: 7, bay: 3.5, w: 0.5, h: 0.52, y: 0.27, mull: 0.85, belt: 1 }
};
export const STYLE_LIST = Object.values(FACADE_STYLE).sort((a, b) => a.id - b.id);
