package in.codefarm.ai.common.web;

import java.util.Locale;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.core.convert.converter.ConverterFactory;
import org.springframework.format.FormatterRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** The contract writes enum values in lower case, so {@code ?status=active} means {@code ACTIVE}. */
@Configuration(proxyBeanMethods = false)
class LowercaseEnumParameters implements WebMvcConfigurer, ConverterFactory<String, Enum<?>> {

    @Override
    public void addFormatters(FormatterRegistry registry) {
        registry.addConverterFactory(this);
    }

    @Override
    @SuppressWarnings({"unchecked", "rawtypes"})
    public <T extends Enum<?>> Converter<String, T> getConverter(Class<T> type) {
        return value -> (T) Enum.valueOf((Class) type, value.toUpperCase(Locale.ROOT));
    }
}
