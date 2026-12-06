import type { ReactNode } from "react";
import { Component } from "react";

interface Props {
    children: ReactNode;
    label: string;
}

interface State {
    error: Error | null;
}

/** The app's only class component. */
export class ErrorBoundary extends Component<Props, State> {
    override state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    override render(): ReactNode {
        if (this.state.error) {
            return (
                <section role="alert">
                    <h2>Something broke in {this.props.label}</h2>
                    <pre>{String(this.state.error)}</pre>
                    <button type="button" onClick={() => this.setState({ error: null })}>
                        Try again
                    </button>
                </section>
            );
        }
        return this.props.children;
    }
}
