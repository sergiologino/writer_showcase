package io.altacod.publisher.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import java.io.IOException;
import java.net.http.HttpClient;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.CertificateFactory;
import java.time.Duration;

/**
 * Единый {@link RestClient} для исходящих вызовов к внешним API каналов.
 * Свойства JVM (системный прокси и т.д.) применяются до {@link RestClient#create()}.
 */
@Configuration
@EnableConfigurationProperties(PublisherOutboundHttpProperties.class)
public class OutboundRestClientConfig {

    public static final String OUTBOUND_REST_CLIENT = "outboundRestClient";
    public static final String MAX_REST_CLIENT = "maxRestClient";
    public static final String MAX_API_BASE_URL = "https://platform-api2.max.ru";

    @Bean(name = OUTBOUND_REST_CLIENT)
    public RestClient outboundRestClient(PublisherOutboundHttpProperties httpProps) {
        httpProps.applyJvmNetworkingProperties();
        return RestClient.create();
    }

    @Bean(name = MAX_REST_CLIENT)
    public RestClient maxRestClient(PublisherOutboundHttpProperties httpProps)
            throws GeneralSecurityException, IOException {
        httpProps.applyJvmNetworkingProperties();
        var requests = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .sslContext(maxSslContext())
                .connectTimeout(Duration.ofSeconds(15))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build());
        requests.setReadTimeout(Duration.ofSeconds(30));
        return RestClient.builder().baseUrl(MAX_API_BASE_URL).requestFactory(requests).build();
    }

    static SSLContext maxSslContext() throws GeneralSecurityException, IOException {
        KeyStore roots = KeyStore.getInstance(KeyStore.getDefaultType());
        roots.load(null, null);
        try (var pem = new ClassPathResource("max-russian-trusted-root.pem").getInputStream()) {
            roots.setCertificateEntry("russian-trusted-root", CertificateFactory.getInstance("X.509")
                    .generateCertificate(pem));
        }
        var trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(roots);
        var tls = SSLContext.getInstance("TLS");
        tls.init(null, trust.getTrustManagers(), null);
        return tls;
    }
}
