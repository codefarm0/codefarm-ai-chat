package in.codefarm.ai.tools.service;

import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.select.NodeTraversor;
import org.jsoup.select.NodeVisitor;

/**
 * A page as plain text: its words, without menus, scripts or what a reader can't see. Hidden text
 * is a common place for instructions meant for a model. Removing it helps, but the defence is that
 * tools which change something always ask the user.
 */
final class PageText {

    record Text(String title, String text, int words) {}

    private static final Set<String> BLOCKS = Set.of("p", "div", "section", "article", "main", "br", "li", "tr", "pre", "blockquote",
            "h1", "h2", "h3", "h4", "h5", "h6", "dt", "dd", "figcaption", "table", "ul", "ol");

    private PageText() {}

    static Text of(byte[] body, String contentType, String url) {
        String type = contentType == null ? "text/html" : contentType.toLowerCase(Locale.ROOT);
        if (type.startsWith("text/plain") || type.startsWith("text/markdown")) {
            String text = new String(body, charset(type)).strip();
            return new Text(url, text, words(text));
        }
        Document doc = Jsoup.parse(new String(body, charset(type)), url);
        doc.select("script, style, noscript, template, svg, iframe, object, embed, form, nav, header, footer, aside, "
                + "[hidden], [aria-hidden=true], [style~=(?i)display\\s*:\\s*none], [style~=(?i)visibility\\s*:\\s*hidden]").remove();
        StringBuilder out = new StringBuilder();
        Element root = doc.selectFirst("main, article");
        NodeTraversor.traverse(new NodeVisitor() {
            @Override
            public void head(Node node, int depth) {
                if (node instanceof TextNode t) {
                    out.append(t.text());
                } else if (node instanceof Element e && BLOCKS.contains(e.normalName())) {
                    out.append('\n');
                    if (e.normalName().matches("h[1-6]")) {
                        out.append("#".repeat(e.normalName().charAt(1) - '0')).append(' ');
                    } else if (e.normalName().equals("li")) {
                        out.append("- ");
                    }
                }
            }

            @Override
            public void tail(Node node, int depth) {
                if (node instanceof Element e && BLOCKS.contains(e.normalName())) {
                    out.append('\n');
                }
            }
        }, root != null ? root : doc.body());
        String text = out.toString().replaceAll("[ \\t\\x0B\\f\\r]+", " ").replaceAll(" ?\\n ?", "\n").replaceAll("\\n{3,}", "\n\n").strip();
        String title = doc.title().isBlank() ? url : doc.title().strip();
        return new Text(title, text, words(text));
    }

    private static Charset charset(String contentType) {
        int at = contentType.indexOf("charset=");
        if (at >= 0) {
            try {
                return Charset.forName(contentType.substring(at + 8).replace("\"", "").split(";")[0].strip());
            } catch (IllegalArgumentException e) {
                // Unknown: UTF-8, as most pages are.
            }
        }
        return StandardCharsets.UTF_8;
    }

    private static int words(String text) {
        return text.isBlank() ? 0 : text.split("\\s+").length;
    }
}
