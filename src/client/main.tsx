import { render } from 'preact';
import './fonts';
import './styles/tokens.css';
import './styles/base.css';
import './kit/kit.css';
import './styles/shell.css';
import { App } from './app/App';
import { installKeyboardGuard } from './app/keyboard';

installKeyboardGuard();

// Dev only: the browser party simulator's hooks (window.__fpg, ?autopilot=1). Not in builds.
if (import.meta.env.DEV) void import('./dev/simHooks');

render(<App />, document.getElementById('app')!);
