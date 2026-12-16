import { DropdownMenu } from "radix-ui";

import { createInviteLink, signOut } from "./api";
import { HOME_URL } from "./location";

import type { User } from "../../drawings-server/src/types";

export const AccountMenu = ({
  user,
  onShowPeople,
  attempt,
}: {
  user: User;
  onShowPeople: () => void;
  attempt: (action: () => Promise<unknown>) => Promise<void>;
}) => {
  return (
    <div className="account">
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="account__button">
          <span className="account__initial">{[...user.name][0]}</span>
          <span className="account__name">{user.name}</span>
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          className="home-menu"
          align="start"
          sideOffset={4}
        >
          {user.isOwner && (
            <DropdownMenu.Item onSelect={onShowPeople}>
              People
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onSelect={() =>
              attempt(async () => {
                window.location.assign(await createInviteLink(user.id));
                window.location.reload();
              })
            }
          >
            Change password
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item
            onSelect={() =>
              attempt(async () => {
                await signOut();
                window.location.assign(HOME_URL);
              })
            }
          >
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>
  );
};
