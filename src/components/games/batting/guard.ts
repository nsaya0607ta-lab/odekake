/**
 * 遊んでいるあいだ、指の動きがブラウザや端末の「スワイプ」（もどる・すすむ・画面の引っぱり・拡大・ルーペ）にならないようにする
 * =============================================================
 * ・iPhone の、画面のはしからの「もどる」スワイプは、CSS の touch-action では止まらない。ふれた瞬間（touchstart）に止める
 * ・それでもページをもどす操作が来たら（Android のはしからのスワイプや、もどるボタン）、ゲームを消さずに「ひとやすみ」にする
 */
import { useEffect, useRef, type RefObject } from "react";

/** ボタンの上で指をはなしたと見なす、まわりのゆとり（px） */
const ROOM = 12;
const MARK = "battingGuard";

/** on のあいだ、box の中にふれた指を、ゲームだけのものにする（ひとやすみなどのまどが出ているあいだは、on にしない。スクロールできなくなる） */
export function useTouchGuard(box: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    const held = new Map<number, HTMLElement>();
    const start = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      // 止めると、ボタンのタップも来なくなる。指をはなしたときに、自分で押す
      const button = (e.target as Element).closest<HTMLElement>("button, a");
      if (button && e.defaultPrevented) held.set(e.changedTouches[0]!.identifier, button);
    };
    const move = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        const button = held.get(t.identifier);
        held.delete(t.identifier);
        if (!button || e.type === "touchcancel") continue;
        const r = button.getBoundingClientRect();
        if (t.clientX > r.left - ROOM && t.clientX < r.right + ROOM && t.clientY > r.top - ROOM && t.clientY < r.bottom + ROOM) button.click();
      }
    };
    el.addEventListener("touchstart", start, { passive: false });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [box, on]);
}

/** on のあいだにページをもどされたら、もどらずに onBack（ひとやすみ）。もう一度もどせば、ほんとうにもどる */
export function useBackGuard(on: boolean, onBack: () => void): void {
  const playing = useRef(on);
  playing.current = on;
  /** いまの場所が、かさねた記録の上か */
  const above = useRef(false);

  // 遊びはじめるときに、同じページの記録を1つかさねておく。もどされても、まずこれが消えるだけですむ
  useEffect(() => {
    above.current = !!window.history.state?.[MARK];
    if (!on || above.current) return;
    window.history.pushState({ [MARK]: true }, "");
    above.current = true;
  }, [on]);

  useEffect(() => {
    const path = window.location.pathname;
    const pop = () => {
      const was = above.current;
      above.current = !!window.history.state?.[MARK];
      // かさねた記録が消えたときだけ。ほかのページへ移るところなら、なにもしない
      if (!was || above.current || window.location.pathname !== path) return;
      if (playing.current) onBack();
      else window.history.back();
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [onBack]);
}
