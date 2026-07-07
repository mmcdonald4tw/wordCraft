import './ui/styles.css';
import { Engine } from './engine/engine';
import { startClock } from './engine/clock';
import { loadPackFromUrl } from './pack/loader';
import { mountApp } from './ui/app';

const root = document.getElementById('app')!;

async function boot(): Promise<void> {
  // Pick a pack with ?pack=<id>; the BFG pack is the default experience.
  const packId = new URLSearchParams(location.search).get('pack') ?? 'bfg';
  try {
    const pack = await loadPackFromUrl(`packs/${packId}`);
    document.title = `wordCraft — ${pack.manifest.name}`;
    const engine = new Engine(pack, { storage: localStorage });
    mountApp(root, engine);
    engine.start();
    startClock(engine);
  } catch (error) {
    const div = document.createElement('div');
    div.className = 'fatal';
    div.textContent = `Failed to load pack "${packId}":\n\n${(error as Error).message}`;
    root.replaceChildren(div);
  }
}

void boot();
