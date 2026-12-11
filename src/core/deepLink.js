// URL 直达：?b=<建筑id> 打开即飞到该建筑；选中/关闭建筑时同步地址栏（不产生历史记录）。
const PARAM = 'b';

export function readBuildingId() {
  return new URLSearchParams(window.location.search).get(PARAM);
}

export function writeBuildingId(id) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(PARAM, id);
  else url.searchParams.delete(PARAM);
  window.history.replaceState(null, '', url);
}

export function buildingUrl(id) {
  const url = new URL(window.location.href);
  url.searchParams.set(PARAM, id);
  return url.toString();
}
