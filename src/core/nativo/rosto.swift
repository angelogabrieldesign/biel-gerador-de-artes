// Onde está o rosto? — usa o Vision da Apple, que já vem no macOS.
//
// Por que Vision e não OpenCV: o cv2 5.0 instalado nesta máquina não traz mais
// CascadeClassifier nem os XML do Haar, e o detector novo (YuNet) exige baixar um
// modelo ONNX. O Vision não exige nada, é melhor que Haar e roda em qualquer Mac.
//
// Recebe vários caminhos e devolve UMA linha de JSON por arquivo: o processo leva
// ~1,5s para subir, e pagar isso uma vez por lote é o que torna viável analisar as
// capas já feitas de um cliente.
//
// As coordenadas saem em PORCENTAGEM da imagem, com o eixo Y já virado para o
// sentido de tela (o Vision devolve a origem embaixo).

import Foundation
import Vision
import CoreImage
import AppKit

struct Rosto: Codable {
    let cx: Double, cy: Double, largura: Double, altura: Double, confianca: Double
}
struct Saida: Codable {
    let arquivo: String
    let largura: Int
    let altura: Int
    let rostos: [Rosto]
    let erro: String?
}

func analisar(_ caminho: String) -> Saida {
    guard let imagem = NSImage(contentsOfFile: caminho),
          let cg = imagem.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        return Saida(arquivo: caminho, largura: 0, altura: 0, rostos: [], erro: "não abriu a imagem")
    }

    let pedido = VNDetectFaceRectanglesRequest()
    let manipulador = VNImageRequestHandler(cgImage: cg, options: [:])
    do {
        try manipulador.perform([pedido])
    } catch {
        return Saida(arquivo: caminho, largura: cg.width, altura: cg.height, rostos: [], erro: "\(error)")
    }

    let achados: [Rosto] = (pedido.results ?? []).map { obs in
        let c = obs.boundingBox  // 0..1, origem embaixo à esquerda
        return Rosto(
            cx: (c.midX * 100).rounded(toPlaces: 1),
            // Vira o eixo: quem lê pensa em "altura a partir do topo".
            cy: ((1 - c.midY) * 100).rounded(toPlaces: 1),
            largura: (c.width * 100).rounded(toPlaces: 1),
            altura: (c.height * 100).rounded(toPlaces: 1),
            confianca: Double(obs.confidence).rounded(toPlaces: 2)
        )
    }
    return Saida(arquivo: caminho, largura: cg.width, altura: cg.height, rostos: achados, erro: nil)
}

extension Double {
    func rounded(toPlaces n: Int) -> Double {
        let d = pow(10.0, Double(n))
        return (self * d).rounded() / d
    }
}

let codificador = JSONEncoder()
for caminho in CommandLine.arguments.dropFirst() {
    let s = analisar(caminho)
    if let dados = try? codificador.encode(s), let texto = String(data: dados, encoding: .utf8) {
        print(texto)
    }
}
