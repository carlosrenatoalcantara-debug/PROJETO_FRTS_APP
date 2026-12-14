/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // `primary` é a cor DA EMPRESA (tenant): o EmpresaContext a sobrescreve
        // em runtime por `--cor-primaria`. Continua sendo o laranja por padrão,
        // e é ela que vai para PDF e e-mail. Não é a identidade institucional.
        primary: {
          50:  '#fff7ed',
          100: '#ffedd5',
          200: '#fed7aa',
          300: '#fdba74',
          400: '#fb923c',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
          800: '#9a3412',
          900: '#7c2d12',
        },

        // `brand` é a identidade da Forte Solar, lida das variáveis CSS do
        // site institucional (fortesolar.com.br, :root). Vale para navegação,
        // títulos, superfícies e ação institucional — o que não pertence ao
        // tenant. Os nomes são os do próprio site.
        brand: {
          deep:        '#24533f', // --deep: títulos, sidebar
          forest:      '#397b62', // --forest: ação, links
          forestHover: '#326c56', // forest 12% mais escuro, como o tenant faz
          leaf:        '#8fbd68', // --leaf
          sun:         '#f4bb19', // --sun: ação principal (o site usa nos CTAs)
          sunHover:    '#dba716',
          sunInk:      '#294c38', // texto sobre sun, como no site
          ink:         '#263c32', // --ink: texto
          // --muted do site é #687a70, que dá 4.42:1 sobre cream — abaixo de
          // AA. Escurecido 2% para 4.55:1: indistinguível a olho, legível em
          // tela densa de trabalho.
          muted:       '#66786e',
          line:        '#e4ece6', // --line
          cream:       '#fbfcf8', // --cream: fundo de página
          sky:         '#e4f5f8', // --sky
          subtle:      '#e5f3e9', // fundo verde suave dos cards do site
        },

        sidebar: {
          bg:     '#24533f', // brand.deep
          hover:  '#2d6650',
          active: '#397b62', // brand.forest
          text:   '#b9cfc3',
          textActive: '#fbfcf8',
        },
      },
      borderRadius: {
        // --radius do site é 24px; aqui ele fica para superfícies grandes.
        // Controles densos seguem nos raios do Tailwind.
        brand: '24px',
      },
      boxShadow: {
        brand: '0 18px 48px rgba(36, 83, 63, .10)', // --shadow do site
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
