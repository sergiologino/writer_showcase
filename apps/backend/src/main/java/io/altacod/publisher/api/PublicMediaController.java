package io.altacod.publisher.api;

import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

import javax.imageio.ImageIO;
import javax.imageio.stream.FileImageInputStream;
import java.io.IOException;
import java.io.ByteArrayOutputStream;

@RestController
@RequestMapping("/api/public/w/{workspaceSlug}/media")
public class PublicMediaController {

    private final MediaService mediaService;

    public PublicMediaController(MediaService mediaService) {
        this.mediaService = mediaService;
    }

    @GetMapping("/{mediaId}/file")
    public ResponseEntity<Resource> file(@PathVariable String workspaceSlug, @PathVariable Long mediaId) {
        MediaService.MediaFileView view = mediaService.mediaFileForPublicDownload(workspaceSlug, mediaId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(view.contentType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, "inline")
                .body(view.resource());
    }

    @GetMapping(value = "/{mediaId}/max.png", produces = MediaType.IMAGE_PNG_VALUE)
    public ResponseEntity<byte[]> maxImage(@PathVariable String workspaceSlug,
            @PathVariable Long mediaId) throws IOException {
        var view = mediaService.mediaFileForPublicDownload(workspaceSlug, mediaId);
        if (!"image/webp".equalsIgnoreCase(view.contentType())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "WebP image not found");
        }
        try (var input = new FileImageInputStream(view.resource().getFile())) {
            var readers = ImageIO.getImageReadersByFormatName("WebP");
            var reader = readers.next();
            try {
                reader.setInput(input);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                int sampling = Math.max(1, (Math.max(width, height) + 2047) / 2048);
                var params = reader.getDefaultReadParam();
                params.setSourceSubsampling(sampling, sampling, 0, 0);
                var png = new ByteArrayOutputStream();
                ImageIO.write(reader.read(0, params), "PNG", png);
                return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG).body(png.toByteArray());
            } finally {
                reader.dispose();
            }
        }
    }
}
