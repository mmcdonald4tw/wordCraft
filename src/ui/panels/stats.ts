import type { StatsSnapshot } from '../../engine/events';

export function createStatsPanel(parent: HTMLElement): { update(s: StatsSnapshot): void } {
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `
    <h2>Character</h2>
    <div><span class="stat-name"></span> <span class="stat-level"></span></div>
    <div class="bar-label"><span>HP</span><span class="hp-text"></span></div>
    <div class="bar"><div class="fill hp"></div></div>
    <div class="bar-label"><span class="resource-name"></span><span class="resource-text"></span></div>
    <div class="bar"><div class="fill resource"></div></div>
    <div class="bar-label"><span class="xp-name"></span><span class="xp-text"></span></div>
    <div class="bar"><div class="fill xp"></div></div>
    <div class="statline combatline"></div>
    <div class="statline goldline"></div>
    <div class="statuses"></div>
  `;
  parent.appendChild(panel);
  const q = <T extends HTMLElement>(sel: string) => panel.querySelector(sel) as T;

  return {
    update(s: StatsSnapshot) {
      q('.stat-name').textContent = s.name;
      q('.stat-level').textContent = `— level ${s.level}`;
      q('.hp-text').textContent = `${s.hp}/${s.maxHp}`;
      q<HTMLElement>('.fill.hp').style.width = `${(100 * s.hp) / Math.max(1, s.maxHp)}%`;
      q('.resource-name').textContent = s.terminology.resource;
      q('.resource-text').textContent = `${s.resource}/${s.maxResource}`;
      q<HTMLElement>('.fill.resource').style.width = `${(100 * s.resource) / Math.max(1, s.maxResource)}%`;
      q('.xp-name').textContent = s.terminology.xp;
      q('.xp-text').textContent = s.xpToNext === null ? 'MAX' : `${s.xp}/${s.xpToNext}`;
      q<HTMLElement>('.fill.xp').style.width =
        s.xpToNext === null ? '100%' : `${(100 * s.xp) / Math.max(1, s.xpToNext)}%`;
      q('.combatline').textContent = `atk ${s.attack}  def ${s.defense}  spd ${s.speed}`;
      q('.goldline').textContent = `${s.gold} ${s.terminology.currency}`;
      q('.statuses').textContent = s.statuses.length
        ? s.statuses.map((st) => `${st.status} (${st.duration}r)`).join('  ')
        : '';
    },
  };
}
