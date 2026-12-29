import { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";

// xterm rounds the width of the whole canvas to CSS pixels. Its next fit uses
// that width divided by the current column count. With fractional glyph widths,
// returning to the very same viewport can therefore gain or lose one column.
export class TerminalFit extends FitAddon {
  private readonly host: HTMLElement;
  private readonly terminal: Terminal;
  private settled: { key: string; cols: number }[] = [];

  constructor(host: HTMLElement, terminal: Terminal) {
    super();
    this.host = host;
    this.terminal = terminal;
  }

  private widthKey() {
    return [this.host.clientWidth, this.terminal.options.fontSize, window.devicePixelRatio].join("/");
  }

  // Only remember sizes sent to the PTY, never the intermediate animation frames.
  rememberSize() {
    if (!this.host.clientWidth) return;
    const key = this.widthKey();
    const other = this.settled.find(size => size.key !== key);
    this.settled = [{ key, cols: this.terminal.cols }];
    if (other) this.settled.push(other);
  }

  override proposeDimensions() {
    const next = super.proposeDimensions();
    if (!next) return;
    const key = this.widthKey();
    const prior = this.settled.find(size => size.key === key);
    if (prior && Math.abs(prior.cols - next.cols) === 1) next.cols = prior.cols;
    return next;
  }
}
