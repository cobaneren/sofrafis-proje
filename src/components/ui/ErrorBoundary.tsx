import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Uygulama hatası:', error, info);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      let friendly = 'Bir şeyler ters gitti. Sayfayı yenileyip tekrar deneyebilirsin.';
      if (this.state.errorMessage.includes('Missing or insufficient permissions')) {
        friendly = 'Hesap erişim izni doğrulanamadı. Yeniden giriş yapmayı dene.';
      }
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
          <div className="max-w-sm w-full glass-card rounded-[28px] p-6 text-center space-y-4">
            <h1 className="text-[18px] font-bold">Bir hata oluştu</h1>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {friendly}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full h-11 rounded-2xl bg-[var(--accent)] text-white text-[14px] font-semibold"
            >
              Uygulamayı yenile
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
