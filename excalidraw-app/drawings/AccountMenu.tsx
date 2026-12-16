import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { createInviteLink, signOut } from "./api";
import { HOME_URL } from "./location";
import { PeopleDialog } from "./PeopleDialog";

import type { User } from "../../drawings-server/src/types";

export const AccountMenu = ({
  user,
  isDark,
  attempt,
}: {
  user: User;
  isDark: boolean;
  attempt: (action: () => Promise<unknown>) => Promise<void>;
}) => {
  const [isShowingPeople, setIsShowingPeople] = useState(false);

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
            <DropdownMenu.Item onSelect={() => setIsShowingPeople(true)}>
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
      {isShowingPeople && (
        <PeopleDialog
          user={user}
          isDark={isDark}
          attempt={attempt}
          onClose={() => setIsShowingPeople(false)}
        />
      )}
    </div>
  );
};
