/** Remove the test project and its volumes. Never touches the `campusflow` demo project. */
import { compose, PROJECT } from './compose.ts';

await compose('--profile', '*', 'down', '--volumes', '--remove-orphans');
console.log(`removed Compose project ${PROJECT}`);
