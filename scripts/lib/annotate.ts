// GitHub annotations for the local scripts (smoke, sim). On GitHub Actions a failure printed this way
// shows on the pull request's checks and in the check run's annotations, which agents can read through
// the API without the job log. Elsewhere it prints nothing (the scripts' own log lines say it all).

const onActions = process.env.GITHUB_ACTIONS === 'true';

/** Escapes a workflow-command message (see GitHub's "workflow commands" docs). */
const esc = (s: string) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
/** Escapes a workflow-command property, where `:` and `,` also separate fields. */
const escProp = (s: string) => esc(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** One error annotation: `title` names what failed (e.g. "smoke: forgery"), `message` says how. */
export function annotateError(title: string, message: string): void {
  if (onActions) console.log(`::error title=${escProp(title)}::${esc(message)}`);
}
