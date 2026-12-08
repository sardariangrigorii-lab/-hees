// [ТЗ3 TBL-05…08] The standalone HTML opens no socket. LAN play is enabled by the operator URL.
export function phoneLink(receive) {
  const credential = new URLSearchParams(location.hash.slice(1)).get("host");
  if (!credential || new URLSearchParams(location.search).get("table") !== "1")
    return { send() {}, enabled: false };
  const socket = new WebSocket(
    (location.protocol === "https:" ? "wss://" : "ws://") +
      location.host +
      "/play",
  );
  const pending = [];
  let online = false;
  socket.onopen = () =>
    socket.send(JSON.stringify({ t: "host", key: credential }));
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.t === "online") {
      online = true;
      for (const item of pending.splice(0)) socket.send(JSON.stringify(item));
    } else receive(m);
  };
  socket.onclose = () => {
    online = false;
    receive({ t: "offline" });
  };
  return {
    enabled: true,
    send(m) {
      if (online) socket.send(JSON.stringify(m));
      else if (m.t === "match" && socket.readyState < 2) pending.push(m);
    },
  };
}
