import { AccessRequestsScreen } from '../../admin/AccessRequestsScreen';

// The admin's access-request queue (#76). Any signed-in account can open the address; only the
// server's answer shows the queue, and everyone else sees that the page isn't available.
export default function AccessRequests() {
  return <AccessRequestsScreen />;
}
