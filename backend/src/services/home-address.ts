import fs from 'node:fs';
import os from 'node:os';
import { isIPv4 } from 'node:net';

/**
 * The server's address on the home network, found without the administrator: apps and browsers at
 * home stream straight from it (through its own name and certificate) instead of through the
 * public address, which depends on the internet connection and the router.
 */

/** Where the home address came from: set by hand, the server's own network card, or the address someone opened the web interface with. */
export type HomeAddressSource = 'manual' | 'network' | 'browser';

export interface HomeAddress {
  address: string;
  source: HomeAddressSource;
}

type Interfaces = ReturnType<typeof os.networkInterfaces>;

/**
 * Network cards that are not the home network: Docker and other container networks, virtual
 * machines and VPN tunnels (Linux, Windows and macOS names).
 */
const VIRTUAL_INTERFACE = /^(?:docker|br-|veth|virbr|vnet|cni|flannel|podman|cali|weave|vxlan|kube|cilium|lxc|lxd|incus|tun|tap|wg|tailscale|zt|utun|vmnet|vboxnet|bridge|awdl|llw|ham)|virtual|vmware|hyper-v|vethernet|wsl|loopback|pseudo/i;
/** The network cards Docker makes on a host (seen with host networking, never inside a bridge network). */
const DOCKER_HOST_INTERFACE = /^(?:docker\d|br-|veth)/i;

/** A private IPv4 address of a home network (10/8, 172.16/12, 192.168/16). */
export function isHomeLanAddress(address: string): boolean {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168);
}

export function isVirtualInterface(name: string): boolean {
  return VIRTUAL_INTERFACE.test(name);
}

/** The home network addresses on this machine's own network cards (container, VM and VPN cards skipped). */
export function interfaceHomeAddresses(interfaces: Interfaces = os.networkInterfaces()): string[] {
  const found: string[] = [];
  for (const [name, items] of Object.entries(interfaces)) {
    if (isVirtualInterface(name)) continue;
    for (const item of items ?? []) {
      if (!item.internal && item.family === 'IPv4' && isHomeLanAddress(item.address) && !found.includes(item.address)) found.push(item.address);
    }
  }
  return found;
}

/**
 * Inside Docker with a bridge network (the usual setup): the network cards are the container's, not
 * the home network's. With host networking Docker's own cards (docker0, br-…, veth…) are visible.
 */
export function inDockerBridge(interfaces: Interfaces = os.networkInterfaces(), inDocker = runningInDocker()): boolean {
  return inDocker && !Object.keys(interfaces).some((name) => DOCKER_HOST_INTERFACE.test(name));
}

function runningInDocker(): boolean {
  try {
    return fs.existsSync('/.dockerenv');
  } catch {
    return false;
  }
}

function inSubnet(address: string, network: string, netmask: string): boolean {
  const n = (ip: string) => ip.split('.').reduce((r, o) => ((r << 8) | Number(o)) >>> 0, 0);
  const mask = n(netmask);
  return (n(address) & mask) === (n(network) & mask);
}

/**
 * The private address in a request's Host header ("192.168.1.10:8096" → "192.168.1.10"), when
 * someone at home opened this server by its home address; null for a name, a public or loopback
 * address, or (in a Docker bridge network) an address of the container's own network.
 */
export function homeAddressFromHost(host: string | undefined, interfaces: Interfaces = os.networkInterfaces(), bridge = inDockerBridge(interfaces)): string | null {
  if (!host) return null;
  const address = host.trim().replace(/:\d+$/, '');
  if (!isHomeLanAddress(address)) return null;
  if (bridge) {
    for (const items of Object.values(interfaces)) {
      for (const item of items ?? []) {
        if (item.family !== 'IPv4') continue;
        if (item.address === address || inSubnet(address, item.address, item.netmask)) return null;
      }
    }
  }
  return address;
}

/**
 * The home address to use: the one set by hand; else in a Docker bridge network the address the
 * web interface was last opened with at home; else this machine's own network card (the one the
 * web interface was opened with when there are several), or that address when no card has one.
 */
export function pickHomeAddress(options: { manual: string; seen: string; interfaces?: Interfaces; bridge?: boolean }): HomeAddress | null {
  if (options.manual) return { address: options.manual, source: 'manual' };
  const interfaces = options.interfaces ?? os.networkInterfaces();
  const bridge = options.bridge ?? inDockerBridge(interfaces);
  const seen = options.seen && isHomeLanAddress(options.seen) ? options.seen : '';
  if (bridge) return seen ? { address: seen, source: 'browser' } : null;
  const own = interfaceHomeAddresses(interfaces);
  if (seen && own.includes(seen)) return { address: seen, source: 'network' };
  if (own[0]) return { address: own[0], source: 'network' };
  return seen ? { address: seen, source: 'browser' } : null;
}
