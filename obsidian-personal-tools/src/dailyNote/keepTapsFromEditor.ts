/** The events of a tap before its `click`. */
const TAP_EVENTS = ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup'] as const;

/**
 * On a phone, the editor answers a tap anywhere in it by putting the cursor there, which opens the
 * keyboard. A tap on a widget is for its buttons and links, so the editor must not see it: the events
 * of the tap stop at the widget, and `mousedown` loses its default, which would focus the editor. The
 * `click` still reaches the buttons and links inside, which handle it.
 */
export function keepTapsFromEditor(el: EventTarget): void {
	for (const type of TAP_EVENTS) {
		el.addEventListener(type, (evt) => {
			evt.stopPropagation();
			if (type === 'mousedown') evt.preventDefault();
		}, { passive: type !== 'mousedown' });
	}
}
