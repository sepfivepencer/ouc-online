// 顶部按钮：建筑标签开关、昼夜切换、全景复位。
const NIGHT = { bg: 0x0b192c, sun: 1.85, sunColor: 0xfffbeb, hemi: 0.85 };
const DAY = { bg: 0xbae6fd, sun: 2.4, sunColor: 0xffffff, hemi: 1.2 };

export function setupToolbar({ scene, sunLight, hemiLight, labelObjects, onResetCamera }) {
  const btnLabels = document.getElementById('btn-toggle-labels');
  let labelsVisible = true;
  btnLabels.addEventListener('click', () => {
    labelsVisible = !labelsVisible;
    labelObjects.forEach((l) => (l.visible = labelsVisible));
    btnLabels.classList.toggle('active', labelsVisible);
  });

  const btnDayNight = document.getElementById('btn-toggle-daynight');
  let isNight = true;
  btnDayNight.addEventListener('click', () => {
    isNight = !isNight;
    const p = isNight ? NIGHT : DAY;
    scene.background.set(p.bg);
    scene.fog.color.set(p.bg);
    sunLight.intensity = p.sun;
    sunLight.color.set(p.sunColor);
    hemiLight.intensity = p.hemi;
    btnDayNight.classList.toggle('active', !isNight);
  });

  document.getElementById('btn-reset-cam').addEventListener('click', onResetCamera);
}
