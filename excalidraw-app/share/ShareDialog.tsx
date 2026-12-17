import { trackEvent } from "@excalidraw/excalidraw/analytics";
import { copyTextToSystemClipboard } from "@excalidraw/excalidraw/clipboard";
import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { FilledButton } from "@excalidraw/excalidraw/components/FilledButton";
import { Switch } from "@excalidraw/excalidraw/components/Switch";
import { TextField } from "@excalidraw/excalidraw/components/TextField";
import {
  copyIcon,
  playerPlayIcon,
  playerStopFilledIcon,
  share,
  shareIOS,
  shareWindows,
} from "@excalidraw/excalidraw/components/icons";
import { useUIAppState } from "@excalidraw/excalidraw/context/ui-appState";
import { useCopyStatus } from "@excalidraw/excalidraw/hooks/useCopiedIndicator";
import { useI18n } from "@excalidraw/excalidraw/i18n";
import { KEYS, getFrame } from "@excalidraw/common";
import { useEffect, useRef, useState } from "react";

import { atom, useAtom, useAtomValue } from "../app-jotai";
import { activeRoomLinkAtom } from "../collab/Collab";
import { getDrawingUrl } from "../drawings/location";

import "./ShareDialog.scss";
import { QRCode } from "./QRCode";

import type { CollabAPI } from "../collab/Collab";
import type { DrawingActions } from "../drawings/useDrawingActions";

export const isShareDialogOpenAtom = atom(false);

const getShareIcon = () => {
  const navigator = window.navigator as any;
  const isAppleBrowser = /Apple/.test(navigator.vendor);
  const isWindowsBrowser = navigator.appVersion.indexOf("Win") !== -1;

  if (isAppleBrowser) {
    return shareIOS;
  } else if (isWindowsBrowser) {
    return shareWindows;
  }

  return share;
};

type ShareDialogProps = {
  collabAPI: CollabAPI | null;
  drawingActions: DrawingActions;
};

const LinkRow = ({
  link,
  title,
  onError,
}: {
  link: string;
  title: string;
  onError: (message: string) => void;
}) => {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const { onCopy, copyStatus } = useCopyStatus();

  const copyLink = async () => {
    try {
      await copyTextToSystemClipboard(link);
      onCopy();
    } catch (e) {
      onError(t("errors.copyToSystemClipboardFailed"));
    }
    ref.current?.select();
  };

  const shareLink = async () => {
    try {
      await navigator.share({ title, url: link });
    } catch (error: any) {
      // Just ignore.
    }
  };

  return (
    <div className="ShareDialog__linkRow">
      <TextField
        ref={ref}
        label="Link"
        readonly
        fullWidth
        value={link}
        onCopy={onCopy}
      />
      {"share" in navigator && (
        <FilledButton
          size="large"
          variant="icon"
          label="Share"
          icon={getShareIcon()}
          className="ShareDialog__share"
          onClick={shareLink}
        />
      )}
      <FilledButton
        size="large"
        label={t("buttons.copyLink")}
        icon={copyIcon}
        status={copyStatus}
        onClick={copyLink}
      />
    </div>
  );
};

const ShareDialogInner = ({
  collabAPI,
  drawingActions,
  handleClose,
}: ShareDialogProps & { handleClose: () => void }) => {
  const { t } = useI18n();
  const roomLink = useAtomValue(activeRoomLinkAtom);
  const [isBusy, setIsBusy] = useState(false);
  const { info, setShared, refresh } = drawingActions;
  const isShared = info.isShared || info.isProjectShared;

  useEffect(() => {
    refresh();
  }, [refresh]);

  const changeShared = async (shared: boolean) => {
    setIsBusy(true);
    const isDone = await setShared(shared);
    setIsBusy(false);
    return isDone;
  };

  const startSession = async () => {
    if (isShared || (await changeShared(true))) {
      trackEvent("share", "room creation", `ui (${getFrame()})`);
      collabAPI?.startCollaboration(null);
    }
  };

  const stopSession = () => {
    trackEvent("share", "room closed");
    collabAPI?.stopCollaboration();
  };

  return (
    <Dialog size="small" onCloseRequest={handleClose} title={t("labels.share")}>
      <div className="ShareDialog">
        <div className="ShareDialog__row">
          <label htmlFor="share-drawing">
            Everyone with an account
            {info.isProjectShared && (
              <span className="ShareDialog__note">Shared folder</span>
            )}
          </label>
          <Switch
            name="share-drawing"
            checked={isShared}
            disabled={
              isBusy || !info.canManage || info.isProjectShared || !!roomLink
            }
            onChange={changeShared}
          />
        </div>
        {isShared && (
          <LinkRow
            link={
              roomLink || `${window.location.origin}${getDrawingUrl(info.id)}`
            }
            title={info.name}
            onError={(message) => collabAPI?.setCollabError(message)}
          />
        )}
        {collabAPI && (
          <>
            <div className="ShareDialog__row ShareDialog__row--separate">
              <span>{t("labels.liveCollaboration").replace(/\./g, "")}</span>
              {roomLink ? (
                <FilledButton
                  variant="outlined"
                  color="danger"
                  label={t("roomDialog.button_stopSession")}
                  icon={playerStopFilledIcon}
                  onClick={stopSession}
                />
              ) : (
                <FilledButton
                  variant="outlined"
                  label={t("roomDialog.button_startSession")}
                  icon={playerPlayIcon}
                  onClick={startSession}
                />
              )}
            </div>
            {roomLink && (
              <>
                <TextField
                  defaultValue={collabAPI.getUsername()}
                  placeholder="Your name"
                  label="Your name"
                  onChange={collabAPI.setUsername}
                  onKeyDown={(event) =>
                    event.key === KEYS.ENTER && handleClose()
                  }
                />
                <QRCode value={roomLink} />
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
};

export const ShareDialog = (props: ShareDialogProps) => {
  const [isOpen, setIsOpen] = useAtom(isShareDialogOpenAtom);

  const { openDialog } = useUIAppState();

  useEffect(() => {
    if (openDialog) {
      setIsOpen(false);
    }
  }, [openDialog, setIsOpen]);

  return isOpen ? (
    <ShareDialogInner {...props} handleClose={() => setIsOpen(false)} />
  ) : null;
};
