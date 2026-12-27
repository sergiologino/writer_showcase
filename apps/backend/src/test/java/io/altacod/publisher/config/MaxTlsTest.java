package io.altacod.publisher.config;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

class MaxTlsTest {
    @Test
    void loadsTheOfficialRootAsAValidCa() throws Exception {
        try (var pem = new ClassPathResource("max-russian-trusted-root.pem").getInputStream()) {
            var cert = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(pem);
            cert.checkValidity();
            assertThat(cert.getBasicConstraints()).isNotNegative();
            cert.verify(cert.getPublicKey());
            assertThat(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded())))
                    .isEqualTo("d26d2d0231b7c39f92cc738512ba54103519e4405d68b5bd703e9788ca8ecf31");
        }
        assertThat(OutboundRestClientConfig.maxSslContext().getProtocol()).isEqualTo("TLS");
    }
}
