package in.codefarm.ai.tools.service;

import io.netty.handler.codec.http.HttpHeaderNames;
import io.netty.resolver.AbstractAddressResolver;
import io.netty.resolver.AddressResolver;
import io.netty.resolver.AddressResolverGroup;
import io.netty.util.concurrent.EventExecutor;
import io.netty.util.concurrent.Promise;
import java.io.ByteArrayOutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.stereotype.Component;
import reactor.core.Exceptions;
import reactor.core.publisher.Mono;
import reactor.netty.http.client.HttpClient;

/**
 * Fetches public web pages, and nothing else. Every address is checked where the connection is
 * made, in the resolver, so a name can't resolve to a public address for the check and to a
 * private one for the connection (DNS rebinding). Redirects are followed here, each checked again.
 */
@Component
class PageFetcher {

    record Page(URI url, String contentType, byte[] body, boolean cut) {}

    /** Why a page couldn't be read, in words for the model and the user. */
    static final class Refused extends RuntimeException {
        Refused(String message) {
            super(message, null, false, false);
        }
    }

    static final String PRIVATE = "Private addresses are blocked.";

    private final WebProperties properties;
    private final HttpClient http;

    PageFetcher(WebProperties properties) {
        this.properties = properties;
        this.http = HttpClient.create()
                .resolver(new CheckedResolvers(properties.localPorts()))
                .followRedirect(false)
                .noProxy()
                .responseTimeout(properties.pageTimeout())
                .headers(h -> h.set(HttpHeaderNames.USER_AGENT, "CodefarmAI/1.0 (page reader)")
                        .set(HttpHeaderNames.ACCEPT, "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1"));
    }

    Page fetch(URI url) {
        URI current = check(url);
        for (int hop = 0; hop <= properties.maxRedirects(); hop++) {
            Response response = get(current);
            if (response.status >= 300 && response.status < 400 && response.location != null) {
                current = check(current.resolve(response.location));
                continue;
            }
            if (response.status >= 400) {
                throw new Refused("The page answered with status " + response.status + ".");
            }
            return new Page(current, response.contentType, response.body, response.cut);
        }
        throw new Refused("The page redirected too often.");
    }

    /** What can be said about an address before connecting. */
    URI check(URI url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) {
            throw new Refused("Only http and https addresses can be read.");
        }
        if (url.getRawUserInfo() != null) {
            throw new Refused("Addresses with a user name or password can't be read.");
        }
        if (url.getHost() == null || url.getHost().isBlank()) {
            throw new Refused("That isn't a web address.");
        }
        return url;
    }

    private record Response(int status, String location, String contentType, byte[] body, boolean cut) {}

    private Response get(URI url) {
        int max = properties.maxPageBytes();
        try {
            return http.get()
                    .uri(url)
                    .response((res, body) -> {
                        AtomicInteger total = new AtomicInteger();
                        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                        return body.asByteArray()
                                .takeUntil(chunk -> total.addAndGet(chunk.length) >= max)
                                .doOnNext(bytes::writeBytes)
                                .then(Mono.fromSupplier(() -> {
                                    byte[] all = bytes.toByteArray();
                                    boolean cut = all.length >= max;
                                    return new Response(res.status().code(), res.responseHeaders().get(HttpHeaderNames.LOCATION),
                                            res.responseHeaders().get(HttpHeaderNames.CONTENT_TYPE), cut ? Arrays.copyOf(all, max) : all, cut);
                                }));
                    })
                    .single()
                    .block(properties.pageTimeout().plusSeconds(1));
        } catch (RuntimeException e) {
            throw explain(Exceptions.unwrap(e));
        }
    }

    private static RuntimeException explain(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            switch (t) {
                case Refused r -> {
                    return r;
                }
                case UnknownHostException u -> {
                    return new Refused("That address doesn't exist.");
                }
                case InterruptedException i -> {
                    return Exceptions.propagate(i);
                }
                case java.util.concurrent.TimeoutException x -> {
                    return new Refused("The page took too long.");
                }
                case io.netty.handler.timeout.ReadTimeoutException x -> {
                    return new Refused("The page took too long.");
                }
                case reactor.netty.http.client.PrematureCloseException x -> {
                    return new Refused("The page closed the connection.");
                }
                case java.net.ConnectException x -> {
                    return new Refused("The page couldn't be reached.");
                }
                case javax.net.ssl.SSLException x -> {
                    return new Refused("The page's certificate isn't valid.");
                }
                case IllegalStateException x when x.getMessage() != null && x.getMessage().startsWith("Timeout") -> {
                    return new Refused("The page took too long.");
                }
                default -> {}
            }
        }
        return new Refused("The page couldn't be read.");
    }

    /** Resolves names with the JDK, as Netty's default does, and lets only public addresses through. */
    private static final class CheckedResolvers extends AddressResolverGroup<InetSocketAddress> {

        private final List<Integer> localPorts;

        CheckedResolvers(List<Integer> localPorts) {
            this.localPorts = localPorts;
        }

        @Override
        protected AddressResolver<InetSocketAddress> newResolver(EventExecutor executor) {
            return new AbstractAddressResolver<>(executor, InetSocketAddress.class) {
                @Override
                protected boolean doIsResolved(InetSocketAddress address) {
                    // Never trust an address resolved elsewhere: an IP in the URL is checked too.
                    return false;
                }

                @Override
                protected void doResolve(InetSocketAddress address, Promise<InetSocketAddress> promise) {
                    try {
                        promise.setSuccess(allowed(address).getFirst());
                    } catch (Exception e) {
                        promise.setFailure(e);
                    }
                }

                @Override
                protected void doResolveAll(InetSocketAddress address, Promise<List<InetSocketAddress>> promise) {
                    try {
                        promise.setSuccess(allowed(address));
                    } catch (Exception e) {
                        promise.setFailure(e);
                    }
                }
            };
        }

        /** All of a name's addresses must be public, not just the first. */
        private List<InetSocketAddress> allowed(InetSocketAddress address) throws UnknownHostException {
            InetAddress[] all = address.isUnresolved()
                    ? InetAddress.getAllByName(address.getHostString())
                    : new InetAddress[] {address.getAddress()};
            for (InetAddress a : all) {
                boolean testPort = a.isLoopbackAddress() && localPorts.contains(address.getPort());
                if (!PublicAddresses.isPublic(a) && !testPort) {
                    throw new Refused(PRIVATE);
                }
            }
            return Arrays.stream(all).map(a -> new InetSocketAddress(a, address.getPort())).toList();
        }
    }
}
