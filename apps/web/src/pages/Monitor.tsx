import { useCallback, useState } from 'react';
import { Activity, Cpu, Radar, ScrollText, Server } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AgentStatus, CandidateSummary, HealthReport, LogEntry } from '../lib/api';
import { useResource, useSocketEvent } from '../lib/hooks';
import { SERVICE_LABEL, formatDate, formatUptime, shortAddress } from '../lib/format';
import { Empty, ErrorNote, PageHeader, Panel, RiskBadge, StatusDot } from '../components/ui';

const MAX_LIVE_LOGS = 100;

export function Monitor() {
  const health = useResource<HealthReport>('/health');
  const status = useResource<AgentStatus>('/agent/status');
  const logs = useResource<LogEntry[]>('/logs?limit=50');
  const candidates = useResource<CandidateSummary[]>('/candidates?limit=10');
  const [liveLogs, setLiveLogs] = useState<LogEntry[]>([]);

  const onLog = useCallback((entry: LogEntry) => {
    setLiveLogs((prev) => [entry, ...prev].slice(0, MAX_LIVE_LOGS));
  }, []);
  const reloadStatus = status.reload;
  const onStatus = useCallback(() => reloadStatus(), [reloadStatus]);
  const live = useSocketEvent<LogEntry>('log:entry', onLog);
  useSocketEvent('agent:status', onStatus);

  const allLogs = [...liveLogs, ...(logs.data ?? [])].filter(
    (entry, index, list) => list.findIndex((e) => e.id === entry.id) === index,
  );

  return (
    <>
      <PageHeader title="Monitor" subtitle="Status agen, layanan, dan aktivitas terbaru." />
      <div className="grid cols-3">
        <Panel title="Status Agen" icon={Cpu}>
          <ErrorNote message={status.error} />
          {status.data && (
            <dl className="kv">
              <dt>Kondisi</dt>
              <dd>
                <StatusDot state={status.data.state} />
              </dd>
              <dt>Agen eksekusi</dt>
              <dd>{status.data.enabled ? 'Aktif' : 'Nonaktif (belum ada modul eksekusi)'}</dd>
              <dt>Heartbeat terakhir</dt>
              <dd>{formatDate(status.data.lastHeartbeatAt)}</dd>
              <dt>Versi worker</dt>
              <dd>{status.data.workerVersion ?? '—'}</dd>
            </dl>
          )}
        </Panel>
        <Panel title="Layanan" icon={Server}>
          <ErrorNote message={health.error} />
          {health.data && (
            <dl className="kv">
              {Object.entries(health.data.checks).map(([name, state]) => (
                <div key={name} className="kv-row">
                  <dt>{SERVICE_LABEL[name] ?? name}</dt>
                  <dd>
                    <StatusDot state={state} />
                  </dd>
                </div>
              ))}
              <dt>Uptime API</dt>
              <dd>{formatUptime(health.data.uptimeSeconds)}</dd>
            </dl>
          )}
        </Panel>
        <Panel title="Realtime" icon={Activity}>
          <dl className="kv">
            <dt>Socket</dt>
            <dd>
              <StatusDot state={live ? 'up' : 'down'} />
            </dd>
            <dt>Log masuk (sesi ini)</dt>
            <dd>{liveLogs.length}</dd>
          </dl>
        </Panel>
      </div>

      <div className="grid cols-2">
        <Panel title="Kandidat Token" icon={Radar}>
          <ErrorNote message={candidates.error} />
          {candidates.data?.length === 0 && (
            <Empty
              icon={Radar}
              title="Belum ada kandidat"
              hint="Kandidat muncul setelah Pemindai X berjalan."
            />
          )}
          {candidates.data && candidates.data.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Proyek</th>
                  <th>Akun</th>
                  <th>Risiko</th>
                  <th>Skor</th>
                </tr>
              </thead>
              <tbody>
                {candidates.data.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/kandidat/${c.id}`} className="mono">
                        {c.projectName
                          ? `$${c.projectName}`
                          : c.tokenAddress
                            ? shortAddress(c.tokenAddress)
                            : '—'}
                      </Link>
                    </td>
                    <td>@{c.accountUsername}</td>
                    <td>
                      <RiskBadge level={c.riskLevel} />
                    </td>
                    <td>{c.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Log Aktivitas" icon={ScrollText}>
          <ErrorNote message={logs.error} />
          {allLogs.length === 0 && !logs.loading && (
            <Empty icon={ScrollText} title="Belum ada log" />
          )}
          <ul className="log-list">
            {allLogs.map((entry) => (
              <li key={entry.id} className={`log log-${entry.level}`}>
                <span className="log-time">{formatDate(entry.createdAt)}</span>
                <span className="log-src">{entry.source}</span>
                <span>{entry.message}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
