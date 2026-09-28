// Crocheter la porte de service comme une équipe qui se parle : le Technicien relâche chaque goupille au milieu
// de la zone (« Maintenant ! »), et ne touche pas à la serrure pendant que la ronde passe (« Stop ! »).
import { PIN_ZONE } from '../shared/crew';
import type { HeistInstance } from '../server/heist';

export function pickService(h: HeistInstance, id: string, advance: (s: number) => void) {
  for (let i = 0; i < 400 && h.todo.has('service'); i++) {
    if (h.snapshot().lock?.pat) {
      advance(0.5);
      continue;
    }
    h.onAct(id, '@service');
    while (h.players.get(id)!.act && h.lock.h < h.lock.z + PIN_ZONE / 2 && !h.snapshot().lock?.pat) advance(0.05);
    h.onAct(id, null);
  }
}
