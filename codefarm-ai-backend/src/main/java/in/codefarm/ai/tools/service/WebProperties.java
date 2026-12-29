package in.codefarm.ai.tools.service;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param searchUrl the SearXNG instance; web tools are offered only when it is set
 * @param localPorts loopback ports the page reader may open anyway. For tests only, so that they
 *     can serve pages themselves. Empty everywhere else.
 */
@ConfigurationProperties("codefarm.web")
record WebProperties(
        String searchUrl,
        @DefaultValue("5") int searchResults,
        @DefaultValue("10s") Duration pageTimeout,
        @DefaultValue("2097152") int maxPageBytes,
        @DefaultValue("5") int maxRedirects,
        @DefaultValue List<Integer> localPorts) {

    boolean enabled() {
        return searchUrl != null && !searchUrl.isBlank();
    }
}
