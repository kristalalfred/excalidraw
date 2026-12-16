import {
  DotsHorizontalIcon,
  PlusIcon,
} from "@excalidraw/excalidraw/components/icons";
import clsx from "clsx";
import { Dialog, DropdownMenu } from "radix-ui";
import { useCallback, useEffect, useState } from "react";

import { createInviteLink, listPeople, setPersonRemoved } from "./api";

import type { Person, User } from "../../drawings-server/src/types";

const CopyLink = ({ label, url }: { label: string; url: string }) => {
  const [isCopied, setIsCopied] = useState(false);

  return (
    <label className="home-dialog__link">
      {label}
      <div>
        <input
          className="home-input"
          value={url}
          readOnly
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          className="home-button home-button--primary"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setIsCopied(true);
          }}
        >
          {isCopied ? "Copied" : "Copy link"}
        </button>
      </div>
    </label>
  );
};

export const PeopleDialog = ({
  user,
  isDark,
  attempt,
  onClose,
}: {
  user: User;
  isDark: boolean;
  attempt: (action: () => Promise<unknown>) => Promise<void>;
  onClose: () => void;
}) => {
  const [people, setPeople] = useState<Person[]>([]);
  const [link, setLink] = useState<{ label: string; url: string } | null>(null);

  const refresh = useCallback(
    () => attempt(async () => setPeople(await listPeople())),
    [attempt],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  const showLink = (label: string, userId?: string) =>
    attempt(async () =>
      setLink({ label, url: await createInviteLink(userId) }),
    );

  const setRemoved = ({ id }: Person, removed: boolean) =>
    attempt(async () => {
      await setPersonRemoved(id, removed);
      await refresh();
    });

  return (
    <Dialog.Root open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Overlay className="home-dialog__overlay" />
      <Dialog.Content
        className={clsx("home-dialog", { "home-dialog--dark": isDark })}
        aria-describedby={undefined}
      >
        <div className="home-dialog__header">
          <Dialog.Title>People</Dialog.Title>
          <button
            type="button"
            className="home-button"
            onClick={() => showLink("Invite for one person, valid for 7 days")}
          >
            {PlusIcon}
            Invite
          </button>
        </div>
        {link && <CopyLink key={link.url} {...link} />}
        <ul>
          {people.map((person) => (
            <li
              key={person.id}
              className={clsx("person", { "person--removed": person.removed })}
            >
              <span className="account__initial">{[...person.name][0]}</span>
              <span className="person__name">{person.name}</span>
              {person.isOwner && <span className="person__note">Owner</span>}
              {person.id !== user.id && (
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger
                    className="drawing-card__menu-button"
                    aria-label={`Options for ${person.name}`}
                  >
                    {DotsHorizontalIcon}
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="home-menu"
                      align="end"
                      sideOffset={4}
                    >
                      {person.removed ? (
                        <DropdownMenu.Item
                          onSelect={() => setRemoved(person, false)}
                        >
                          Let back in
                        </DropdownMenu.Item>
                      ) : (
                        <>
                          <DropdownMenu.Item
                            onSelect={() =>
                              showLink(
                                `New password link for ${person.name}, valid for 7 days`,
                                person.id,
                              )
                            }
                          >
                            Reset password
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className="home-menu__danger"
                            onSelect={() => setRemoved(person, true)}
                          >
                            Remove
                          </DropdownMenu.Item>
                        </>
                      )}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              )}
            </li>
          ))}
        </ul>
      </Dialog.Content>
    </Dialog.Root>
  );
};
