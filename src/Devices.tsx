import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Power, RefreshCw, Monitor, Check } from "lucide-react";
import { ApiError, change, read, type Device, type Permission } from "./api";
import { Sky } from "./Sky";

function DeviceControl({
  device,
  canRead,
  canWake,
}: {
  device: Device;
  canRead: boolean;
  canWake: boolean;
}) {
  const [seconds, setSeconds] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const path = "devices/" + encodeURIComponent(device.id);
  const status = useQuery({
    queryKey: ["device", device.id],
    queryFn: () => read<"ONLINE" | "UNKNOWN">(path + "/status"),
    enabled: canRead,
  });
  const wake = useMutation({
    mutationFn: () => change(path + "/wake", "POST"),
    onSuccess: () => setSeconds(30),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 429) setSeconds(30);
    },
    onSettled: () => setConfirm(false),
  });
  useEffect(() => {
    if (seconds > 0) {
      const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [seconds]);
  const online = status.data === "ONLINE" && !status.error;
  return (
    <div className="device">
      <div className="row">
        <small>
          <Monitor />
          WAKE ON LAN
        </small>
        {canRead && (
          <button
            aria-label="기기 상태 새로고침"
            disabled={status.isFetching}
            onClick={() => status.refetch()}
          >
            <RefreshCw />
          </button>
        )}
      </div>
      <h2>{device.name}</h2>
      {canRead && (
        <div className={"signal " + (online ? "online" : "")}>
          <i />
          {status.isFetching
            ? "확인 중"
            : online
              ? "온라인"
              : status.isError
                ? "상태 조회 실패"
                : "상태 미확인"}
        </div>
      )}
      <div className="actions">
        {canWake &&
          (confirm ? (
            <>
              <button
                className="primary"
                disabled={wake.isPending}
                onClick={() => wake.mutate()}
              >
                {wake.isPending ? "전송 중…" : "켜기 요청 전송"}
              </button>
              <button
                disabled={wake.isPending}
                onClick={() => setConfirm(false)}
              >
                취소
              </button>
            </>
          ) : (
            <button
              className="primary"
              disabled={seconds > 0 || online}
              onClick={() => setConfirm(true)}
            >
              <Power />
              {seconds
                ? `${seconds}초 후 재시도`
                : online
                  ? "이미 켜져 있어요"
                  : "컴퓨터 켜기"}
            </button>
          ))}
      </div>
      <div aria-live="polite">
        {wake.isSuccess && seconds > 0 && (
          <p>
            <Check />
            패킷 전송 완료 · 실제 부팅 여부는 별도로 확인하세요.
          </p>
        )}
        {wake.error && <p role="alert">{wake.error.message}</p>}
      </div>
    </div>
  );
}

export function Devices({ grants }: { grants: Permission[] }) {
  const canRead = grants.includes("DEVICE_STATUS"),
    canWake = grants.includes("DEVICE_WAKE");
  const query = useQuery({
    queryKey: ["devices"],
    queryFn: () => read<Device[]>("devices"),
    enabled: canRead,
  });
  // The backend exposes one configured target, even for wake-only members.
  const devices = canRead
    ? query.data
    : canWake
      ? [{ id: "main", name: "메인 컴퓨터" }]
      : [];
  return (
    <section className="hero">
      <Sky />
      {devices?.length ? (
        devices.map((d) => (
          <DeviceControl
            key={d.id}
            device={d}
            canRead={canRead}
            canWake={canWake}
          />
        ))
      ) : (
        <div className="device">
          <small>
            <Monitor />
            WAKE ON LAN
          </small>
          <h2>
            {!canRead
              ? "기기 권한 없음"
              : query.isError
                ? "기기 조회 실패"
                : query.isPending
                  ? "기기 확인 중…"
                  : "등록된 기기가 없어요"}
          </h2>
          <p>
            {!canRead
              ? "기기 접근은 소유자의 허용이 필요해요."
              : (query.error?.message ??
                (query.data ? "서버에서 메인 컴퓨터를 등록해 주세요." : ""))}
          </p>
          {canRead && !query.isPending && (
            <button className="primary" onClick={() => query.refetch()}>
              <RefreshCw />
              다시 확인
            </button>
          )}
        </div>
      )}
    </section>
  );
}
