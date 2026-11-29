import { connect } from "node:http2";
import { readFileSync } from "node:fs";
import { sign } from "node:crypto";

export function appleNotifier({
  team,
  keyId,
  keyFile,
  topic,
  production = false,
}) {
  if (!team || !keyId || !keyFile || !topic) return undefined;
  const key = readFileSync(keyFile);
  let jwt,
    expires = 0;
  const encode = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  return async (device, title, message) => {
    if (!device) return;
    if (Date.now() >= expires) {
      const input =
        encode({ alg: "ES256", kid: keyId }) +
        "." +
        encode({ iss: team, iat: Math.floor(Date.now() / 1000) });
      jwt =
        input +
        "." +
        sign("sha256", Buffer.from(input), {
          key,
          dsaEncoding: "ieee-p1363",
        }).toString("base64url");
      expires = Date.now() + 45 * 60000;
    }
    const client = connect(
      production
        ? "https://api.push.apple.com"
        : "https://api.sandbox.push.apple.com",
    );
    try {
      await new Promise((resolve, reject) => {
        client.on("error", reject);
        const stream = client.request({
          ":method": "POST",
          ":path": "/3/device/" + device,
          "apns-topic": topic,
          "apns-push-type": "alert",
          "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600),
          authorization: "bearer " + jwt,
        });
        let accepted = false;
        stream.on("response", (headers) => {
          accepted = headers[":status"] === 200;
        });
        stream.on("error", reject);
        stream.on("end", () =>
          accepted
            ? resolve()
            : reject(Error("아이폰 알림을 전달하지 못했어요.")),
        );
        stream.setTimeout(10000, () => {
          stream.close();
          reject(Error("아이폰 알림 응답 시간이 끝났어요."));
        });
        stream.resume();
        stream.end(
          JSON.stringify({
            aps: {
              alert: { title: title.slice(0, 90), body: message.slice(0, 250) },
              sound: "default",
            },
          }),
        );
      });
    } finally {
      client.destroy();
    }
  };
}
