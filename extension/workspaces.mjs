import { LEASE_MS, pausedError } from "./shared.mjs";

export const emptyState = () => ({ workspaces: [], owner: "agent" });

export class Workspaces {
  constructor(state, removeTab, save, now = Date.now) {
    this.state = state;
    this.removeTab = removeTab;
    this.save = save;
    this.now = now;
  }
  find(key, mode) {
    return this.state.workspaces.find((item) => (item.id === key || item.name === key) && (!mode || item.mode === mode));
  }
  forTab(tabId) { return this.state.workspaces.find((item) => item.tabs.includes(tabId)); }
  promote(item, clientId) {
    item.keep = true;
    item.tabOwners ??= {};
    const lease = item.leases?.find((entry) => entry.clientId === clientId);
    if (lease) lease.keep = true;
    for (const [tabId, owner] of Object.entries(item.tabOwners)) {
      if (owner === clientId) delete item.tabOwners[tabId];
    }
  }
  enter(name, mode, clientId, { create = true, keep = false } = {}) {
    let item = this.find(name, mode);
    if (!item && create) {
      item = { id: `agent-${crypto.randomUUID()}`, name, mode, keep, tabs: [], tabOwners: {}, leases: [], groupId: null, windowId: null };
      this.state.workspaces.push(item);
    }
    if (!item) throw new Error("Chrome Agent workspace not found");
    item.tabOwners ??= {};
    this.renew(item, clientId, true);
    if (keep) this.promote(item, clientId);
    return item;
  }
  renew(item, clientId, add = false) {
    if (!item || !clientId) return false;
    const lease = item.leases.find((entry) => entry.clientId === clientId);
    if (lease && (lease.expires > this.now() || add)) lease.expires = this.now() + LEASE_MS;
    else if (lease) return false;
    else if (add) item.leases.push({ clientId, expires: this.now() + LEASE_MS });
    else return false;
    return true;
  }
  async release(clientId, key, keep) {
    const item = key ? this.find(key) : null;
    for (const target of item ? [item] : key ? [] : [...this.state.workspaces]) {
      target.tabOwners ??= {};
      const hasLease = target.leases.some((entry) => entry.clientId === clientId);
      const ownsTabs = Object.values(target.tabOwners).includes(clientId);
      if (keep && (hasLease || ownsTabs)) this.promote(target, clientId);
      if (!hasLease) continue;
      target.leases = target.leases.filter((entry) => entry.clientId !== clientId);
    }
    await this.sweep();
    return { ok: true, removed: Boolean(item && !this.find(item.id)), removedUuid: item && !this.find(item.id) ? item.id : null };
  }
  async remove(item) {
    if (this.state.owner === "user") throw pausedError();
    item.tabOwners ??= {};
    for (const tabId of [...item.tabs]) {
      if (this.state.owner === "user") break;
      if (await this.removeTab(tabId)) {
        item.tabs = item.tabs.filter((id) => id !== tabId);
        delete item.tabOwners[String(tabId)];
      }
    }
    if (!item.tabs.length && this.state.owner !== "user") {
      this.state.workspaces = this.state.workspaces.filter((entry) => entry !== item);
    }
    await this.save();
    return !this.find(item.id);
  }
  async sweep() {
    for (const item of [...this.state.workspaces]) {
      item.tabOwners ??= {};
      item.leases = item.leases.filter((entry) => entry.expires > this.now());
      if (!item.keep && !item.leases.length && this.state.owner !== "user") await this.remove(item);
      if (!this.state.workspaces.includes(item)) continue;
      if (this.state.owner !== "user") {
        const active = new Set(item.leases.map((entry) => entry.clientId));
        for (const [tabId, owner] of Object.entries(item.tabOwners)) {
          if (active.has(owner) || this.state.owner === "user") continue;
          const id = Number(tabId);
          if (!Number.isSafeInteger(id)) { delete item.tabOwners[tabId]; continue; }
          if (await this.removeTab(id)) {
            item.tabs = item.tabs.filter((entry) => entry !== id);
            delete item.tabOwners[tabId];
          }
        }
      }
      if (!item.tabs.length && !item.leases.length && this.state.owner !== "user") {
        this.state.workspaces = this.state.workspaces.filter((entry) => entry !== item);
      }
    }
    await this.save();
  }
  pruneEmpty() {
    if (this.state.owner === "user") return false;
    const before = this.state.workspaces.length;
    this.state.workspaces = this.state.workspaces.filter((item) => item.tabs.length || item.leases.length);
    return this.state.workspaces.length !== before;
  }
  forget(tabId) {
    for (const item of this.state.workspaces) {
      item.tabs = item.tabs.filter((id) => id !== tabId);
      if (item.tabOwners) delete item.tabOwners[String(tabId)];
    }
  }
}
