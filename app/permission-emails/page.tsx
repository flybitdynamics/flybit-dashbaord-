import { PermissionEmails } from "../components/permission-emails/PermissionEmails";
import { RequireAccess } from "../components/RequireAccess";

export const metadata = { title: "Permission Emails — FlyBit" };

export default function PermissionEmailsPage() {
  return (
    <RequireAccess module="documents">
      <PermissionEmails />
    </RequireAccess>
  );
}
