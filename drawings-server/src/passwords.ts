import { randomBytes, scrypt, timingSafeEqual } from "crypto";

const OPTIONS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password.normalize("NFKC"),
      salt,
      KEY_LENGTH,
      OPTIONS,
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );

export const hashPassword = async (password: string) => {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `${salt.toString("base64url")}.${key.toString("base64url")}`;
};

const nobody = hashPassword(randomBytes(16).toString("hex"));

/** Takes as long when there is no such user (`hash` is undefined) */
export const isPassword = async (
  password: string,
  hash: string | undefined,
): Promise<boolean> => {
  const [salt, key] = (hash ?? (await nobody))
    .split(".")
    .map((part) => Buffer.from(part, "base64url"));
  return (
    timingSafeEqual(await derive(password, salt), key) && hash !== undefined
  );
};
