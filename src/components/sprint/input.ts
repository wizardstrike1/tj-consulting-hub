import type { SprintGame } from './engine';
import { actionFor, type Action, type Bindings } from './settings';

type HeldAction = 'left' | 'right' | 'soft';

function isHeld(action: Action): action is HeldAction {
  return action === 'left' || action === 'right' || action === 'soft';
}

// Track physical keys separately so releasing an alternate binding cannot
// cancel an action while its other binding is still held.
export class SprintInput {
  private pressed = new Map<string, Action>();

  constructor(private game: SprintGame) {}

  keyDown(code: string, bindings: Bindings, repeat = false): Action | null {
    const action = actionFor(bindings, code);
    if (repeat && action && !isHeld(action)) return null;
    if (!action || this.pressed.has(code)) return null;
    const alreadyHeld = [...this.pressed.values()].includes(action);
    this.pressed.set(code, action);
    if (isHeld(action)) {
      if (!alreadyHeld) this.game.press(action);
    } else {
      switch (action) {
        case 'hard': this.game.hardDrop(); break;
        case 'cw': this.game.rotate(1); break;
        case 'ccw': this.game.rotate(3); break;
        case 'flip': this.game.rotate(2); break;
        case 'hold': this.game.holdPiece(); break;
      }
    }
    return action;
  }

  keyUp(code: string) {
    const action = this.pressed.get(code);
    this.pressed.delete(code);
    if (action && isHeld(action) && ![...this.pressed.values()].includes(action)) {
      this.game.release(action);
    }
  }

  releaseAll() {
    this.pressed.clear();
    this.game.releaseAll();
  }

  debugState() {
    return [...this.pressed.entries()].map(([code, action]) => ({ code, action }));
  }
}
