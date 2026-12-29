package in.codefarm.ai.tools.service;

import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;

/**
 * Which addresses the page reader may connect to: only public ones. Anything else would let a
 * model, or a page it reads, reach this machine, the home network or a cloud's metadata service
 * (SSRF).
 */
final class PublicAddresses {

    private PublicAddresses() {}

    static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] b = address.getAddress();
        return switch (address) {
            case Inet4Address v4 -> isPublicV4(b);
            case Inet6Address v6 -> isPublicV6(b);
            default -> false;
        };
    }

    private static boolean isPublicV4(byte[] b) {
        int a = b[0] & 0xff;
        int c = b[1] & 0xff;
        return !(a == 0 // "this network"
                || a == 10 || a == 127
                || (a == 100 && c >= 64 && c < 128) // carrier-grade NAT
                || (a == 169 && c == 254) // link-local, and cloud metadata
                || (a == 172 && c >= 16 && c < 32)
                || (a == 192 && c == 168)
                || (a == 192 && c == 0 && (b[2] & 0xff) == 0) // IETF protocol assignments
                || (a == 192 && c == 0 && (b[2] & 0xff) == 2) // documentation
                || (a == 198 && (c == 18 || c == 19)) // benchmarking
                || (a == 198 && c == 51 && (b[2] & 0xff) == 100)
                || (a == 203 && c == 0 && (b[2] & 0xff) == 113)
                || a >= 224); // multicast, reserved and broadcast
    }

    private static boolean isPublicV6(byte[] b) {
        int first = b[0] & 0xff;
        if ((first & 0xfe) == 0xfc) { // unique local, fc00::/7
            return false;
        }
        if (first == 0x20 && (b[1] & 0xff) == 0x01 && (b[2] & 0xff) == 0x0d && (b[3] & 0xff) == 0xb8) { // documentation
            return false;
        }
        // Addresses that carry an IPv4 address: judge that one.
        if (first == 0x20 && (b[1] & 0xff) == 0x02) { // 6to4
            return isPublicV4(new byte[] {b[2], b[3], b[4], b[5]});
        }
        if (isZero(b, 0, 12) || (first == 0 && (b[1] & 0xff) == 0x64 && (b[2] & 0xff) == 0xff && (b[3] & 0xff) == 0x9b && isZero(b, 4, 12))
                || (isZero(b, 0, 10) && (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff)) {
            try {
                // IPv4-compatible, NAT64 and IPv4-mapped addresses
                return isPublic(InetAddress.getByAddress(new byte[] {b[12], b[13], b[14], b[15]}));
            } catch (UnknownHostException e) {
                return false;
            }
        }
        return true;
    }

    private static boolean isZero(byte[] b, int from, int to) {
        for (int i = from; i < to; i++) {
            if (b[i] != 0) {
                return false;
            }
        }
        return true;
    }
}
